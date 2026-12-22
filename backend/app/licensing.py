"""Signed licences for the desktop engine.

The website signs two kinds of token with an Ed25519 *private* key that never
leaves the server (src/lib/license.ts); this engine ships only the matching
*public* key (WIPECLIP_LICENSE_PUBKEY, set by the app's launcher from
src-tauri/license-public-key.txt). Nothing on a user's machine can mint a
token, so a forged or edited one fails verification.

  licence      "WCL1." + b64url(payload JSON) + "." + b64url(signature)
               what the user's plan is, for one device, for a limited time.
  revocations  "WCR1." + same shape: licence ids the server has revoked
               (refunds, chargebacks, cancelled plans, removed devices).

A signature covers a domain prefix plus the payload text exactly as sent, so
nothing is re-serialised and a ticket cannot pass as a licence (or the
reverse). A licence is trusted like this (see evaluate):

  active    now <= exp and now <= until   the plan applies
  grace     exp < now <= min(exp+grace, until)
            the app could not refresh (offline); the plan still applies
  expired   anything later, or past `until` (the paid period itself ended:
            the grace period covers a missed refresh, never a lapsed
            subscription)                  the Free tier applies
  revoked / invalid                         the Free tier applies

Unset public key = unconfigured (local development): nothing here is
enforced and the engine behaves as it did before licences existed.

Limits: this stops forging and editing tokens. It cannot stop someone who
patches the engine or the app itself, and an offline machine learns of a
revocation only on its next refresh.
"""

from __future__ import annotations

import base64
import binascii
import hashlib
import json
import os
import time
from dataclasses import dataclass, field
from typing import Optional

LICENSE_PREFIX = "WCL1."
REVOCATIONS_PREFIX = "WCR1."
LICENSE_DOMAIN = b"wipeclip-license-v1\n"
REVOCATIONS_DOMAIN = b"wipeclip-revocations-v1\n"
TICKET_DOMAIN = b"wipeclip-ticket-v1\n"

# Paid tiers a licence can name. Free needs none.
PAID_TIERS = ("lite", "starter", "pro")
# A mis-issued licence can't carry an unbounded offline grace.
MAX_GRACE_SECONDS = 30 * 86_400
# A device clock this far behind the licence's issue time is not trusted to
# have "gone back" (clocks drift); anything closer is simply used.
CLOCK_SKEW_MS = 5 * 60 * 1000

# What each tier may export on the desktop engine. Mirrors TIER_LIMITS in
# src/lib/entitlements.ts (maxDesktopResolution, compactExport,
# exportBranding, maxExportSeconds); tests/test_licensing.py checks they agree.
TIER_RESOLUTION = {"free": "1080p", "lite": "1080p", "starter": "1080p", "pro": "4k"}
TIER_COMPACT = {"free": True, "lite": False, "starter": False, "pro": False}
RESOLUTION_ORDER = ("720p", "1080p", "4k")


# --- Ed25519 verification (RFC 8032, section 5.1.7) ---------------------------
# Verification only, so no secret is ever handled here and timing does not
# matter. Written out instead of adding a dependency to the frozen engine;
# tests/test_licensing.py runs the RFC's own vectors against it and checks
# tokens signed by Node's OpenSSL.

_P = 2**255 - 19
_L = 2**252 + 27742317777372353535851937790883648493
_D = -121665 * pow(121666, _P - 2, _P) % _P
_SQRT_M1 = pow(2, (_P - 1) // 4, _P)


def _recover_x(y: int, sign: int) -> Optional[int]:
    if y >= _P:
        return None
    x2 = (y * y - 1) * pow(_D * y * y + 1, _P - 2, _P) % _P
    if x2 == 0:
        return None if sign else 0
    x = pow(x2, (_P + 3) // 8, _P)
    if (x * x - x2) % _P != 0:
        x = x * _SQRT_M1 % _P
    if (x * x - x2) % _P != 0:
        return None
    if (x & 1) != sign:
        x = _P - x
    return x


_GY = 4 * pow(5, _P - 2, _P) % _P
_GX = _recover_x(_GY, 0)
assert _GX is not None
_G = (_GX, _GY, 1, _GX * _GY % _P)
_ZERO = (0, 1, 1, 0)


def _add(p: tuple[int, int, int, int], q: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    a = (p[1] - p[0]) * (q[1] - q[0]) % _P
    b = (p[1] + p[0]) * (q[1] + q[0]) % _P
    c = 2 * p[3] * q[3] * _D % _P
    d = 2 * p[2] * q[2] % _P
    e, f, g, h = b - a, d - c, d + c, b + a
    return (e * f % _P, g * h % _P, f * g % _P, e * h % _P)


def _mul(s: int, p: tuple[int, int, int, int]) -> tuple[int, int, int, int]:
    q = _ZERO
    while s > 0:
        if s & 1:
            q = _add(q, p)
        p = _add(p, p)
        s >>= 1
    return q


def _equal(p: tuple[int, int, int, int], q: tuple[int, int, int, int]) -> bool:
    return (p[0] * q[2] - q[0] * p[2]) % _P == 0 and (p[1] * q[2] - q[1] * p[2]) % _P == 0


def _decompress(raw: bytes) -> Optional[tuple[int, int, int, int]]:
    y = int.from_bytes(raw, "little")
    sign = y >> 255
    y &= (1 << 255) - 1
    x = _recover_x(y, sign)
    return None if x is None else (x, y, 1, x * y % _P)


def ed25519_verify(public_key: bytes, message: bytes, signature: bytes) -> bool:
    """True only for a valid Ed25519 signature of `message` by `public_key`."""
    if len(public_key) != 32 or len(signature) != 64:
        return False
    a = _decompress(public_key)
    r = _decompress(signature[:32])
    if a is None or r is None:
        return False
    s = int.from_bytes(signature[32:], "little")
    if s >= _L:  # a malleable signature is not accepted
        return False
    h = int.from_bytes(hashlib.sha512(signature[:32] + public_key + message).digest(), "little") % _L
    return _equal(_mul(s, _G), _add(r, _mul(h, a)))


# --- Tokens ---------------------------------------------------------------------


def _b64url_decode(text: str) -> bytes:
    try:
        return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except (binascii.Error, ValueError) as exc:
        raise ValueError("bad base64") from exc


def public_key_from_text(text: str) -> Optional[bytes]:
    """The 32-byte key from base64url text, or None when unset or malformed."""
    text = (text or "").strip()
    if not text:
        return None
    try:
        raw = _b64url_decode(text)
    except ValueError:
        return None
    return raw if len(raw) == 32 else None


def configured_public_key() -> Optional[bytes]:
    return public_key_from_text(os.environ.get("WIPECLIP_LICENSE_PUBKEY", ""))


def verify_signed(token: str, prefix: str, domain: bytes, public_key: bytes) -> dict:
    """The payload of a correctly signed token.

    Raises:
        ValueError: if it is malformed or the signature is not valid.
    """
    if not isinstance(token, str) or not token.startswith(prefix):
        raise ValueError("wrong token type")
    parts = token[len(prefix):].split(".")
    if len(parts) != 2:
        raise ValueError("malformed token")
    payload_b64, sig_b64 = parts
    if not ed25519_verify(public_key, domain + payload_b64.encode("ascii", "replace"), _b64url_decode(sig_b64)):
        raise ValueError("signature does not match")
    payload = json.loads(_b64url_decode(payload_b64))
    if not isinstance(payload, dict):
        raise ValueError("malformed payload")
    return payload


def verify_ticket_signature(token: str, public_key: bytes) -> bool:
    """A job ticket's third part: the site's Ed25519 signature over its
    payload (see tickets.verify). False for a ticket without one."""
    parts = token.split(".")
    if len(parts) != 3:
        return False
    try:
        return ed25519_verify(public_key, TICKET_DOMAIN + parts[0].encode("ascii", "replace"), _b64url_decode(parts[2]))
    except ValueError:
        return False


# --- Evaluation -------------------------------------------------------------------


@dataclass
class LicenseState:
    """What a licence means right now. `tier` is what to apply: free unless
    the licence is active or in its grace period."""

    status: str  # none | active | grace | expired | revoked | invalid
    tier: str = "free"
    reason: str = ""
    license_id: Optional[str] = None
    user_id: Optional[str] = None
    # When the plan stops applying if nothing refreshes it (ms since epoch).
    valid_until: Optional[int] = None
    grace_ends: Optional[int] = None
    extra: dict = field(default_factory=dict)

    @property
    def paid(self) -> bool:
        return self.status in ("active", "grace")

    def to_json(self) -> dict:
        return {
            "status": self.status,
            "tier": self.tier,
            "reason": self.reason,
            "licenseId": self.license_id,
            "validUntil": self.valid_until,
            "graceEnds": self.grace_ends,
        }


def revoked_ids(token: Optional[str], public_key: bytes) -> frozenset[str]:
    """Licence ids from a signed revocation list; empty when there is none
    or it is not validly signed (an unsigned list proves nothing)."""
    if not token:
        return frozenset()
    try:
        payload = verify_signed(token, REVOCATIONS_PREFIX, REVOCATIONS_DOMAIN, public_key)
    except ValueError:
        return frozenset()
    ids = payload.get("lids")
    return frozenset(i for i in ids if isinstance(i, str)) if isinstance(ids, list) else frozenset()


def _int(value: object) -> Optional[int]:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def evaluate(
    token: Optional[str],
    *,
    public_key: bytes,
    device_id: str,
    now_ms: Optional[int] = None,
    last_seen_ms: int = 0,
    revocations: Optional[str] = None,
) -> LicenseState:
    """Decides what a cached licence token grants on this device right now.

    `last_seen_ms` is the latest time this device has seen (kept by the
    app); the clock used is never earlier than it or than the licence's own
    issue time, so winding the clock back does not stretch a licence.
    """
    if not token:
        return LicenseState("none", reason="No licence.")
    try:
        payload = verify_signed(token, LICENSE_PREFIX, LICENSE_DOMAIN, public_key)
    except (ValueError, json.JSONDecodeError):
        return LicenseState("invalid", reason="The licence is not genuine.")

    lid, sub, dev, plan = payload.get("lid"), payload.get("sub"), payload.get("dev"), payload.get("plan")
    iat, exp, until, grace = _int(payload.get("iat")), _int(payload.get("exp")), payload.get("until"), _int(payload.get("grace"))
    ok = (
        payload.get("v") == 1
        and payload.get("typ") == "license"
        and isinstance(lid, str) and lid
        and isinstance(sub, str) and sub
        and isinstance(dev, str) and dev
        and plan in PAID_TIERS
        and iat is not None and exp is not None and exp >= iat
        and grace is not None and grace >= 0
        and (until is None or _int(until) is not None)
    )
    if not ok:
        return LicenseState("invalid", reason="The licence is malformed.")
    assert isinstance(lid, str) and isinstance(sub, str) and exp is not None and iat is not None and grace is not None

    if dev != device_id:
        return LicenseState("invalid", reason="The licence belongs to another device.", license_id=lid, user_id=sub)
    if lid in revoked_ids(revocations, public_key):
        return LicenseState("revoked", reason="The licence was revoked.", license_id=lid, user_id=sub)

    now = max(now_ms if now_ms is not None else int(time.time() * 1000), last_seen_ms, iat)
    until_ms = _int(until)
    grace_ms = min(grace, MAX_GRACE_SECONDS) * 1000
    # The latest the plan can apply, whatever the grace: the paid period's end.
    hard_end = exp + grace_ms if until_ms is None else min(exp + grace_ms, until_ms)
    base = dict(license_id=lid, user_id=sub, valid_until=min(exp, until_ms) if until_ms is not None else exp, grace_ends=hard_end)

    if until_ms is not None and now > until_ms:
        return LicenseState("expired", reason="The plan has ended.", **base)
    if now <= exp:
        return LicenseState("active", tier=plan, **base)
    if now <= hard_end:
        return LicenseState("grace", tier=plan, reason="Offline: connect to renew the licence.", **base)
    return LicenseState("expired", reason="The licence has expired. Connect to renew it.", **base)


def job_from_license(state: LicenseState, resolution: str, project_text: str) -> dict:
    """The job settings (what a website ticket carries) for an export run on
    a licence instead: the plan's resolution cap and encoding, for this exact
    project. Raises PermissionError for a resolution the plan doesn't include."""
    tier = state.tier
    if resolution not in RESOLUTION_ORDER:
        raise PermissionError("Unknown resolution.")
    if RESOLUTION_ORDER.index(resolution) > RESOLUTION_ORDER.index(TIER_RESOLUTION[tier]):
        needed = next(t for t in ("free", "lite", "starter", "pro") if RESOLUTION_ORDER.index(resolution) <= RESOLUTION_ORDER.index(TIER_RESOLUTION[t]))
        raise PermissionError(f"{resolution} export needs the {needed.capitalize()} plan.")
    return {
        "kind": "export",
        "resolution": resolution,
        "branding": False,
        "compact": TIER_COMPACT[tier],
        "projectHash": hashlib.sha256(project_text.encode()).hexdigest(),
        "local": True,
        "maxSeconds": None,
        "licensed": True,
    }
