"""Desktop licences, the engine half (app/licensing.py, app/tickets.py and the
licence paths of /api/video/export).

Tokens come from backend/tests/fixtures/license_vectors.json, which the
website's own signer produces (tests/desktop/license.test.ts keeps it in sync,
with TEST-ONLY keys). So these tests check the engine against what the site
really signs: valid, forged, edited, expired, revoked and wrong-device
licences, and forged job tickets.

Run from the backend folder:  python -m pytest tests/test_licensing.py
"""

from __future__ import annotations

import base64
import hashlib
import json
import os
import re
import unittest
from pathlib import Path
from unittest import mock

from fastapi import HTTPException

from app import licensing, tickets

V = json.loads((Path(__file__).parent / "fixtures" / "license_vectors.json").read_text(encoding="utf-8"))
PUB = licensing.public_key_from_text(V["publicKey"])
ATTACKER_PUB = licensing.public_key_from_text(V["attackerPublicKey"])
T0 = V["t0"]
DEVICE = V["device"]
DAY = 86_400_000
assert PUB is not None and ATTACKER_PUB is not None


def evaluate(name: str, now: int = T0 + 1000, **kw):
    return licensing.evaluate(V["licenses"][name], public_key=PUB, device_id=kw.pop("device_id", DEVICE), now_ms=now, **kw)


class Ed25519Test(unittest.TestCase):
    """The verifier against RFC 8032 section 7.1 and against OpenSSL."""

    RFC = [
        ("d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a", "",
         "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b"),
        ("3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c", "72",
         "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00"),
    ]  # fmt: skip

    def test_rfc_8032_vectors_verify(self) -> None:
        for pub, msg, sig in self.RFC:
            self.assertTrue(licensing.ed25519_verify(bytes.fromhex(pub), bytes.fromhex(msg), bytes.fromhex(sig)), pub)

    def test_any_change_fails(self) -> None:
        pub, msg, sig = (bytes.fromhex(x) for x in self.RFC[1])
        self.assertFalse(licensing.ed25519_verify(pub, msg + b"x", sig), "another message")
        self.assertFalse(licensing.ed25519_verify(pub, b"s", sig), "another message, same length")
        bad = bytearray(sig)
        bad[5] ^= 1
        self.assertFalse(licensing.ed25519_verify(pub, msg, bytes(bad)), "a flipped bit in R")
        bad = bytearray(sig)
        bad[40] ^= 1
        self.assertFalse(licensing.ed25519_verify(pub, msg, bytes(bad)), "a flipped bit in S")
        self.assertFalse(licensing.ed25519_verify(bytes.fromhex(self.RFC[0][0]), msg, sig), "another key")

    def test_malformed_input_is_false_not_an_error(self) -> None:
        pub, msg, sig = (bytes.fromhex(x) for x in self.RFC[1])
        self.assertFalse(licensing.ed25519_verify(pub[:31], msg, sig))
        self.assertFalse(licensing.ed25519_verify(pub, msg, sig[:63]))
        self.assertFalse(licensing.ed25519_verify(b"\xff" * 32, msg, sig), "not a curve point")
        self.assertFalse(licensing.ed25519_verify(pub, msg, b"\x00" * 64))

    def test_malleable_signature_is_refused(self) -> None:
        # S + L is the same signature mathematically; a strict verifier refuses it.
        pub, msg, sig = (bytes.fromhex(x) for x in self.RFC[1])
        s = int.from_bytes(sig[32:], "little") + licensing._L
        if s < 2**256:
            self.assertFalse(licensing.ed25519_verify(pub, msg, sig[:32] + s.to_bytes(32, "little")))

    def test_the_sites_signatures_verify(self) -> None:
        self.assertEqual(evaluate("valid").status, "active")


class EvaluateTest(unittest.TestCase):
    def test_valid_licence_is_active_with_its_tier(self) -> None:
        s = evaluate("valid")
        self.assertEqual((s.status, s.tier, s.paid), ("active", "pro", True))
        self.assertEqual(s.valid_until, T0 + 7 * DAY)

    def test_forged_with_another_key_is_invalid_and_free(self) -> None:
        for name in ("forgedKey", "fromTicketSignature"):
            s = evaluate(name)
            self.assertEqual((s.status, s.tier, s.paid), ("invalid", "free", False), name)

    def test_edited_after_signing_is_invalid(self) -> None:
        for name in ("upgradedAfterSigning", "extendedAfterSigning"):
            s = evaluate(name)
            self.assertEqual((s.status, s.tier), ("invalid", "free"), name)

    def test_unknown_or_free_plan_names_are_invalid(self) -> None:
        # Correctly signed, but not a plan a licence may name.
        for name in ("badPlan", "freePlan"):
            self.assertEqual(evaluate(name).status, "invalid", name)

    def test_garbage_never_raises(self) -> None:
        for bad in (None, "", "WCL1.", "WCL1.x", "WCL1.x.y", "WCL1.%%%.%%%", "WCL1.a.b.c", "nonsense", V["tickets"]["localSigned"]):
            s = licensing.evaluate(bad, public_key=PUB, device_id=DEVICE, now_ms=T0)
            self.assertFalse(s.paid, repr(bad))
            self.assertEqual(s.tier, "free")

    def test_wrong_device_is_refused(self) -> None:
        s = evaluate("valid", device_id="device-cccccccccccccccc")
        self.assertEqual((s.status, s.tier), ("invalid", "free"))
        self.assertEqual(evaluate("otherDevice").status, "invalid", "a licence for another install can't be copied over")

    def test_active_until_it_expires(self) -> None:
        self.assertEqual(evaluate("valid", now=T0 + 7 * DAY).status, "active", "the last moment")
        self.assertEqual(evaluate("valid", now=T0 + 7 * DAY + 1).status, "grace")

    def test_offline_grace_then_free(self) -> None:
        # 7 day licence, 7 day grace.
        s = evaluate("valid", now=T0 + 10 * DAY)
        self.assertEqual((s.status, s.tier, s.paid), ("grace", "pro", True))
        self.assertEqual(evaluate("valid", now=T0 + 14 * DAY).status, "grace", "the last moment of grace")
        s = evaluate("valid", now=T0 + 14 * DAY + 1)
        self.assertEqual((s.status, s.tier, s.paid), ("expired", "free", False))
        self.assertIn("expired", s.reason)

    def test_grace_is_configurable_per_licence(self) -> None:
        self.assertEqual(evaluate("shortGrace", now=T0 + 8 * DAY).status, "grace")
        self.assertEqual(evaluate("shortGrace", now=T0 + 8 * DAY + 1).status, "expired", "1 day of grace")

    def test_the_paid_period_ending_is_final_whatever_the_grace(self) -> None:
        # Paid until day 3, but the licence itself runs to day 7 (+7 grace).
        self.assertEqual(evaluate("endsEarly", now=T0 + 3 * DAY).status, "active")
        for day in (3.5, 5, 7, 10):
            s = evaluate("endsEarly", now=T0 + int(day * DAY))
            self.assertEqual((s.status, s.tier, s.paid), ("expired", "free", False), day)
        self.assertIn("plan has ended", evaluate("endsEarly", now=T0 + 5 * DAY).reason)

    def test_expired_subscription_downgrades_to_free(self) -> None:
        # `valid` is paid until day 30; well past it (and past refresh + grace).
        s = evaluate("valid", now=T0 + 31 * DAY)
        self.assertEqual((s.status, s.tier), ("expired", "free"))

    def test_no_end_date_licence_expires_by_refresh_deadline_only(self) -> None:
        self.assertEqual(evaluate("noEnd", now=T0 + DAY).status, "active")
        self.assertEqual(evaluate("noEnd", now=T0 + 15 * DAY).status, "expired")

    def test_a_revoked_licence_is_free(self) -> None:
        s = evaluate("valid", revocations=V["revocations"]["listsValid"])
        self.assertEqual((s.status, s.tier, s.paid), ("revoked", "free", False))
        self.assertEqual(s.license_id, V["revokedLicenceId"])

    def test_other_revocations_do_not_affect_it(self) -> None:
        for name in ("listsOther", "empty"):
            self.assertEqual(evaluate("valid", revocations=V["revocations"][name]).status, "active", name)

    def test_a_forged_revocation_list_proves_nothing(self) -> None:
        # Signed by someone else: ignored, not obeyed (and not an error).
        self.assertEqual(licensing.revoked_ids(V["revocations"]["forged"], PUB), frozenset())
        self.assertEqual(licensing.revoked_ids("WCR1.garbage.garbage", PUB), frozenset())
        self.assertEqual(licensing.revoked_ids(V["revocations"]["listsValid"], ATTACKER_PUB), frozenset())

    def test_winding_the_clock_back_does_not_stretch_a_licence(self) -> None:
        # The device has seen day 20; the clock now says day 1.
        s = evaluate("valid", now=T0 + DAY, last_seen_ms=T0 + 20 * DAY)
        self.assertEqual((s.status, s.tier), ("expired", "free"))
        s = evaluate("valid", now=T0 - 5 * DAY)  # behind the issue time: no earlier than issue
        self.assertEqual(s.status, "active")

    def test_state_serialises_for_the_app(self) -> None:
        j = evaluate("valid", now=T0 + 10 * DAY).to_json()
        self.assertEqual(set(j), {"status", "tier", "reason", "licenseId", "validUntil", "graceEnds"})
        self.assertEqual(j["graceEnds"], T0 + 14 * DAY)


class JobFromLicenseTest(unittest.TestCase):
    def job(self, plan_state, resolution: str = "1080p"):
        return licensing.job_from_license(plan_state, resolution, "{}")

    def test_pro_exports_4k_uncompacted_for_this_project(self) -> None:
        job = self.job(evaluate("valid"), "4k")
        self.assertEqual((job["resolution"], job["compact"], job["branding"], job["local"]), ("4k", False, False, True))
        self.assertEqual(job["projectHash"], hashlib.sha256(b"{}").hexdigest())
        self.assertIsNone(job["maxSeconds"])

    def test_lower_tiers_cannot_exceed_their_cap(self) -> None:
        state = licensing.LicenseState("active", tier="starter")
        self.assertEqual(self.job(state, "1080p")["resolution"], "1080p")
        with self.assertRaisesRegex(PermissionError, "Pro"):
            self.job(state, "4k")
        with self.assertRaises(PermissionError):
            self.job(state, "8k")

    def test_tiers_match_the_sites_entitlements(self) -> None:
        ts = (Path(__file__).parents[2] / "src" / "lib" / "entitlements.ts").read_text(encoding="utf-8")
        for tier in ("free", "lite", "starter", "pro"):
            block = re.search(rf"\n  {tier}: \{{(.*?)\n  \}},", ts, re.S)
            self.assertIsNotNone(block, tier)
            text = block.group(1)  # type: ignore[union-attr]
            self.assertEqual(re.search(r'maxDesktopResolution: "(\w+)"', text).group(1), licensing.TIER_RESOLUTION[tier], tier)  # type: ignore[union-attr]
            self.assertEqual(re.search(r"compactExport: (\w+)", text).group(1) == "true", licensing.TIER_COMPACT[tier], tier)  # type: ignore[union-attr]
            self.assertEqual(re.search(r"exportBranding: (\w+)", text).group(1), "false", tier)  # type: ignore[union-attr]
            self.assertEqual(re.search(r"maxExportSeconds: (\w+)", text).group(1), "null", tier)  # type: ignore[union-attr]


class TicketSignatureTest(unittest.TestCase):
    """tickets.verify on the engine: with the public key configured, only a
    ticket the site signed with Ed25519 is accepted."""

    def verify(self, token: str, key: bytes | None = PUB):
        with mock.patch.object(tickets, "LOCAL_MODE", True), mock.patch.object(licensing, "configured_public_key", return_value=key), mock.patch.dict(
            os.environ, {"INTERNAL_API_SECRET": ""}
        ):
            return tickets.verify(token, "export")

    def setUp(self) -> None:
        # The vector tickets expire a day after T0; pin the clock to just after it.
        self.clock = mock.patch.object(tickets.time, "time", return_value=(T0 + 1000) / 1000)
        self.clock.start()

    def tearDown(self) -> None:
        self.clock.stop()

    def test_a_signed_ticket_is_accepted(self) -> None:
        self.assertEqual(self.verify(V["tickets"]["localSigned"])["resolution"], "1080p")

    def test_forged_unsigned_or_edited_tickets_are_refused(self) -> None:
        for name in ("localForged", "hmacOnly", "editedAfterSigning"):
            with self.assertRaises(HTTPException, msg=name) as ctx:
                self.verify(V["tickets"][name])
            self.assertEqual(ctx.exception.status_code, 403, name)

    def test_a_ticket_signed_for_another_key_is_refused(self) -> None:
        with self.assertRaises(HTTPException):
            self.verify(V["tickets"]["localSigned"], ATTACKER_PUB)

    def test_without_a_public_key_nothing_new_is_checked(self) -> None:
        # Development engine: behaves as before licences existed.
        self.assertEqual(self.verify(V["tickets"]["hmacOnly"], None)["kind"], "export")


class StatusEndpointTest(unittest.TestCase):
    """/api/license/status and the licence path of /api/video/export, through the real app."""

    def setUp(self) -> None:
        from fastapi.testclient import TestClient

        from app import main

        self.main = main
        self.patches = [mock.patch.object(main, "LOCAL_MODE", True), mock.patch.object(licensing, "configured_public_key", return_value=PUB)]
        for p in self.patches:
            p.start()
        # The licence fixtures are dated 2026-12; evaluate against that clock.
        self.clock = mock.patch.object(licensing.time, "time", return_value=(T0 + 1000) / 1000)
        self.clock.start()
        self.client = TestClient(main.app)

    def tearDown(self) -> None:
        self.clock.stop()
        for p in reversed(self.patches):
            p.stop()

    def status(self, name: str, **form):
        return self.client.post("/api/license/status", data={"license": V["licenses"][name], "device_id": DEVICE, **form})

    def test_status_reports_active_and_rejects_forgeries(self) -> None:
        ok = self.status("valid").json()
        self.assertEqual((ok["enforced"], ok["status"], ok["tier"]), (True, "active", "pro"))
        for name in ("forgedKey", "upgradedAfterSigning", "otherDevice"):
            bad = self.status(name).json()
            self.assertEqual((bad["status"], bad["tier"]), ("invalid", "free"), name)

    def test_status_applies_the_revocation_list(self) -> None:
        extra = json.dumps({"revocations": V["revocations"]["listsValid"], "lastSeen": 0})
        self.assertEqual(self.status("valid", license_extra=extra).json()["status"], "revoked")

    def test_status_is_unenforced_without_a_key(self) -> None:
        with mock.patch.object(licensing, "configured_public_key", return_value=None):
            self.assertFalse(self.status("forgedKey").json()["enforced"])

    def test_status_refuses_bad_extra_data(self) -> None:
        self.assertEqual(self.status("valid", license_extra="not json").status_code, 400)
        self.assertEqual(self.status("valid", license_extra=json.dumps({"revocations": 5})).status_code, 400)

    def test_the_cloud_backend_has_no_licence_endpoint(self) -> None:
        with mock.patch.object(self.main, "LOCAL_MODE", False):
            self.assertEqual(self.status("valid").status_code, 404)

    def export_job(self, name: str, resolution: str, **kw):
        extra = json.dumps({"lastSeen": 0})
        with mock.patch.object(self.main.licensing, "configured_public_key", return_value=PUB):
            return self.main._license_export_job(V["licenses"][name], kw.get("device", DEVICE), extra, resolution, "{}")

    def test_export_job_from_a_valid_licence(self) -> None:
        job = self.export_job("valid", "4k")
        self.assertEqual((job["resolution"], job["compact"]), ("4k", False))

    def test_export_job_refuses_every_bad_licence(self) -> None:
        for name in ("forgedKey", "upgradedAfterSigning", "extendedAfterSigning", "otherDevice", "badPlan"):
            with self.assertRaises(HTTPException, msg=name) as ctx:
                self.export_job(name, "1080p")
            self.assertEqual(ctx.exception.status_code, 403, name)

    def test_export_job_refuses_an_expired_licence(self) -> None:
        with mock.patch.object(licensing.time, "time", return_value=(T0 + 20 * DAY) / 1000):
            with self.assertRaises(HTTPException) as ctx:
                self.export_job("valid", "1080p")
        self.assertEqual(ctx.exception.status_code, 403)
        self.assertEqual(ctx.exception.detail["code"], "license_expired")  # type: ignore[index]

    def test_export_job_refuses_without_a_key(self) -> None:
        with mock.patch.object(licensing, "configured_public_key", return_value=None):
            with self.assertRaises(HTTPException):
                self.main._license_export_job(V["licenses"]["valid"], DEVICE, "", "1080p", "{}")


class LicensedExportApiTest(unittest.TestCase):
    """The offline export through the real endpoint, with real ffmpeg: a
    licence in place of the site's ticket (the engine in strict mode)."""

    @classmethod
    def setUpClass(cls) -> None:
        import tempfile

        from tests.test_local_path_export import make_video

        cls.dir = tempfile.TemporaryDirectory()
        cls.video = os.path.join(cls.dir.name, "red.mp4")
        make_video(cls.video, "red")

    @classmethod
    def tearDownClass(cls) -> None:
        cls.dir.cleanup()

    def setUp(self) -> None:
        from fastapi.testclient import TestClient

        from app import main

        self.main = main
        self.patches = [
            mock.patch.object(main, "LOCAL_MODE", True),
            mock.patch.object(tickets, "LOCAL_MODE", True),
            mock.patch.object(licensing, "configured_public_key", return_value=PUB),
            mock.patch.object(licensing.time, "time", return_value=(T0 + 1000) / 1000),
            mock.patch.object(main.tickets, "claim", mock.AsyncMock()),
        ]
        for p in self.patches:
            p.start()
        self.client = TestClient(main.app)

    def tearDown(self) -> None:
        for p in reversed(self.patches):
            p.stop()

    def export(self, form: dict):
        from tests.test_local_path_export import project

        text = json.dumps(project(1))
        return self.client.post(
            "/api/video/export",
            data={"project": text, "source_paths": json.dumps([self.video]), **form},
            files=[("project_file", ("p.json", b"", "application/json"))],
        )

    def licensed(self, name: str, resolution: str = "720p", **over):
        return self.export({"license": V["licenses"][name], "device_id": DEVICE, "resolution": resolution, **over})

    def test_a_valid_licence_exports_offline(self) -> None:
        res = self.licensed("valid")
        self.assertEqual(res.status_code, 200, res.text[:300])
        self.assertGreater(len(res.content), 1000)

    def test_forged_expired_and_wrong_device_licences_do_not_export(self) -> None:
        for name in ("forgedKey", "upgradedAfterSigning", "extendedAfterSigning", "otherDevice"):
            self.assertEqual(self.licensed(name).status_code, 403, name)
        self.assertEqual(self.licensed("valid", device_id="device-zzzzzzzzzzzzzzzz").status_code, 403)

    def test_an_expired_licence_does_not_export(self) -> None:
        with mock.patch.object(licensing.time, "time", return_value=(T0 + 20 * DAY) / 1000):
            res = self.licensed("valid")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()["detail"]["code"], "license_expired")

    def test_a_revoked_licence_does_not_export(self) -> None:
        extra = json.dumps({"revocations": V["revocations"]["listsValid"]})
        res = self.licensed("valid", license_extra=extra)
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()["detail"]["code"], "license_revoked")

    def test_a_plan_cannot_export_above_its_resolution(self) -> None:
        self.assertEqual(self.licensed("starter", "1080p").status_code, 200)
        res = self.licensed("starter", "4k")
        self.assertEqual(res.status_code, 403)
        self.assertEqual(res.json()["detail"]["code"], "plan_required")

    def test_no_ticket_and_no_licence_is_refused(self) -> None:
        self.assertEqual(self.export({}).status_code, 403)

    def test_a_forged_ticket_is_refused_and_a_licence_cannot_ride_in_the_ticket_field(self) -> None:
        self.assertEqual(self.export({"ticket": V["tickets"]["localForged"]}).status_code, 403)
        self.assertEqual(self.export({"ticket": V["tickets"]["hmacOnly"]}).status_code, 403)
        self.assertEqual(self.export({"ticket": V["licenses"]["valid"]}).status_code, 403)

    def test_a_licence_is_not_accepted_by_the_cloud_backend(self) -> None:
        with mock.patch.object(self.main, "LOCAL_MODE", False), mock.patch.object(tickets, "LOCAL_MODE", False):
            res = self.licensed("valid")
        self.assertEqual(res.status_code, 403, "the cloud backend only takes the site's tickets")


class ConfigTest(unittest.TestCase):
    def test_public_key_parsing(self) -> None:
        self.assertEqual(licensing.public_key_from_text(V["publicKey"] + "\n"), PUB)
        for bad in ("", "   ", "not base64!", "AAAA", V["publicKey"][:-4]):
            self.assertIsNone(licensing.public_key_from_text(bad), bad)

    def test_configured_key_reads_the_environment(self) -> None:
        with mock.patch.dict(os.environ, {"WIPECLIP_LICENSE_PUBKEY": V["publicKey"]}):
            self.assertEqual(licensing.configured_public_key(), PUB)
        with mock.patch.dict(os.environ, {"WIPECLIP_LICENSE_PUBKEY": ""}):
            self.assertIsNone(licensing.configured_public_key())


if __name__ == "__main__":
    unittest.main()
