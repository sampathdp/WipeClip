// Run with: npm run desktop:test:js
// Desktop licences, the website half (src/lib/license.ts). The engine half
// (backend/app/licensing.py) is tested in backend/tests/test_licensing.py
// against the vectors this file pins in backend/tests/fixtures/license_vectors.json.
import assert from "node:assert/strict";
import { createPrivateKey, generateKeyPairSync } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  issueLicense,
  licenseSettings,
  publicKeyText,
  signRevocations,
  signingKey,
  ticketSignature,
  verifyLicense,
  verifyRevocations,
  verifyTicketSignature,
  type LicenseSettings,
} from "../../src/lib/license.ts";
import { grantFor } from "../../src/lib/licenseService.ts";
import { issueTicket, readTicket } from "../../src/lib/jobTicket.ts";

const FIXTURE = fileURLToPath(new URL("../../backend/tests/fixtures/license_vectors.json", import.meta.url));
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 11, 1);
const SETTINGS: LicenseSettings = { ttlDays: 7, graceDays: 7, maxDevices: 5 };

// Fixed keys, for tests only: Ed25519 signatures are deterministic, so the
// vectors below are reproducible. Never a real key.
const pkcs8 = (seedByte: number) =>
  createPrivateKey({
    key: Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), Buffer.alloc(32, seedByte)]),
    format: "der",
    type: "pkcs8",
  });
const SERVER = pkcs8(1);
const ATTACKER = pkcs8(2);
const PUB = publicKeyText(SERVER);
const DEVICE = "device-aaaaaaaaaaaaaaaa";

const base = { id: "11111111-1111-4111-8111-111111111111", userId: "user-1", deviceId: DEVICE, plan: "pro" as const, until: new Date(T0 + 30 * DAY), now: T0, settings: SETTINGS };

test("a licence verifies with the public key and carries what was issued", () => {
  const { token, payload } = issueLicense(base, SERVER);
  assert.ok(token.startsWith("WCL1."));
  const read = verifyLicense(token, PUB);
  assert.deepEqual(read, payload);
  assert.equal(payload.exp - payload.iat, 7 * DAY);
  assert.equal(payload.grace, 7 * 86_400);
  assert.equal(payload.until, T0 + 30 * DAY);
  assert.equal(payload.dev, DEVICE);
});

test("a licence edited after signing is refused", () => {
  const { token } = issueLicense({ ...base, plan: "lite" }, SERVER);
  const [body, sig] = token.slice("WCL1.".length).split(".");
  const payload = JSON.parse(Buffer.from(body, "base64url").toString());
  payload.plan = "pro";
  payload.until = null;
  const edited = `WCL1.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.${sig}`;
  assert.equal(verifyLicense(edited, PUB), null);
});

test("a licence signed with another key is refused", () => {
  const { token } = issueLicense(base, ATTACKER);
  assert.equal(verifyLicense(token, PUB), null);
});

test("garbage, truncation and the wrong type are refused, never thrown", () => {
  const { token } = issueLicense(base, SERVER);
  for (const bad of ["", "WCL1.", "WCL1.a.b", "WCL1.a.b.c", token.slice(0, -4), token.replace("WCL1.", "WCR1."), `x${token}`]) {
    assert.equal(verifyLicense(bad, PUB), null, bad);
  }
});

test("a ticket's signature cannot pass as a licence, nor the reverse", () => {
  const { token } = issueLicense(base, SERVER);
  const body = token.slice(5).split(".")[0];
  const asTicket = ticketSignature(body, SERVER);
  assert.equal(verifyLicense(`WCL1.${body}.${asTicket}`, PUB), null);
  assert.equal(verifyTicketSignature(body, token.slice(5).split(".")[1], PUB), false);
  assert.equal(verifyTicketSignature(body, asTicket, PUB), true);
});

test("a revocation list is signed, and a forged one is refused", () => {
  const list = signRevocations([base.id, "22222222-2222-4222-8222-222222222222"], SERVER, T0);
  assert.deepEqual(verifyRevocations(list, PUB), [base.id, "22222222-2222-4222-8222-222222222222"]);
  assert.equal(verifyRevocations(signRevocations([], ATTACKER, T0), PUB), null);
});

test("settings come from the environment, within sane limits", () => {
  assert.deepEqual(licenseSettings({}), { ttlDays: 7, graceDays: 7, maxDevices: 5 });
  assert.deepEqual(licenseSettings({ LICENSE_TTL_DAYS: "14", LICENSE_GRACE_DAYS: "3", LICENSE_MAX_DEVICES: "2" }), { ttlDays: 14, graceDays: 3, maxDevices: 2 });
  assert.deepEqual(licenseSettings({ LICENSE_TTL_DAYS: "-1", LICENSE_GRACE_DAYS: "abc", LICENSE_MAX_DEVICES: "0" }), { ttlDays: 7, graceDays: 7, maxDevices: 5 });
  assert.equal(licenseSettings({ LICENSE_GRACE_DAYS: "9999" }).graceDays, 30);
});

test("the signing key is read from a PEM (with escaped newlines) or base64 DER, and must be Ed25519", () => {
  const pem = SERVER.export({ format: "pem", type: "pkcs8" }).toString();
  assert.equal(publicKeyText(signingKey(pem.replace(/\n/g, "\\n"))!), PUB);
  assert.equal(publicKeyText(signingKey(SERVER.export({ format: "der", type: "pkcs8" }).toString("base64"))!), PUB);
  assert.equal(signingKey(""), null);
  assert.equal(signingKey(undefined), null);
  const rsa = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({ format: "pem", type: "pkcs8" }).toString();
  assert.throws(() => signingKey(rsa), /Ed25519/);
});

// --- who gets a licence -------------------------------------------------------

const iso = (ms: number) => new Date(ms).toISOString();
const longAgo = iso(Date.UTC(2026, 0, 1)); // past its 30-day trial

test("grant: Free accounts get no licence", () => {
  assert.equal(grantFor({ plan: "free", plan_expires_at: null, created_at: longAgo }), null);
});

test("grant: a paid plan is licensed until its period ends", () => {
  const end = iso(Date.now() + 20 * DAY);
  assert.deepEqual(grantFor({ plan: "starter", plan_expires_at: end, created_at: longAgo }), { tier: "starter", until: new Date(end) });
});

test("grant: a plan whose period has run out gets nothing (Free)", () => {
  assert.equal(grantFor({ plan: "pro", plan_expires_at: iso(Date.now() - DAY), created_at: longAgo }), null);
});

test("grant: the free Pro trial is licensed as Pro until the trial ends", () => {
  const created = iso(Date.now() - 2 * DAY);
  const g = grantFor({ plan: "free", plan_expires_at: null, created_at: created })!;
  assert.equal(g.tier, "pro");
  assert.ok(g.until && g.until.getTime() > Date.now() && g.until.getTime() < Date.now() + 31 * DAY);
});

test("grant: Lite grandfathered to Starter, and a no-expiry (tester) plan never ends", () => {
  const end = iso(Date.now() + DAY);
  assert.equal(grantFor({ plan: "lite", plan_expires_at: end, created_at: longAgo }, "starter")!.tier, "starter");
  assert.equal(grantFor({ plan: "lite", plan_expires_at: end, created_at: longAgo })!.tier, "lite");
  assert.equal(grantFor({ plan: "pro", plan_expires_at: null, created_at: longAgo })!.until, null);
});

// --- tickets --------------------------------------------------------------------

test("a ticket for the desktop engine carries an Ed25519 signature; a cloud ticket does not", () => {
  const env = { secret: process.env.INTERNAL_API_SECRET, key: process.env.LICENSE_SIGNING_KEY };
  process.env.INTERNAL_API_SECRET = "test-secret";
  process.env.LICENSE_SIGNING_KEY = SERVER.export({ format: "der", type: "pkcs8" }).toString("base64");
  try {
    const local = issueTicket({ kind: "export", resolution: "1080p", branding: false, compact: false, projectHash: "x", local: true });
    const parts = local.split(".");
    assert.equal(parts.length, 3);
    assert.equal(verifyTicketSignature(parts[0], parts[2], PUB), true);
    assert.equal(readTicket(local)?.kind, "export", "the HMAC half still reads as before");
    const cloud = issueTicket({ kind: "export", resolution: "720p", branding: false, compact: false, projectHash: "x" });
    assert.equal(cloud.split(".").length, 2);
    // A payload edited after signing no longer matches its Ed25519 part.
    const edited = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(parts[0], "base64url").toString()), resolution: "4k" })).toString("base64url");
    assert.equal(verifyTicketSignature(edited, parts[2], PUB), false);
  } finally {
    for (const [name, v] of [["INTERNAL_API_SECRET", env.secret], ["LICENSE_SIGNING_KEY", env.key]] as const) {
      if (v === undefined) delete process.env[name];
      else process.env[name] = v;
    }
  }
});

// --- vectors for the engine ------------------------------------------------------

function vectors() {
  const licence = (over: Partial<typeof base>, key = SERVER) => issueLicense({ ...base, ...over }, key).token;
  const body = (token: string) => token.slice(5).split(".")[0];
  const good = licence({});
  const payloadOf = (token: string) => JSON.parse(Buffer.from(body(token), "base64url").toString());
  const edit = (token: string, change: object) =>
    `WCL1.${Buffer.from(JSON.stringify({ ...payloadOf(token), ...change })).toString("base64url")}.${token.slice(5).split(".")[1]}`;
  const lid2 = "33333333-3333-4333-8333-333333333333";
  const ticketBody = Buffer.from(JSON.stringify({ kind: "export", resolution: "1080p", branding: false, compact: false, projectHash: "abc", local: true, id: "t1", exp: T0 + DAY })).toString("base64url");
  return {
    note: "Generated by tests/desktop/license.test.ts with TEST-ONLY keys (seed bytes 0x01 and 0x02). Not secrets.",
    publicKey: PUB,
    attackerPublicKey: publicKeyText(ATTACKER),
    t0: T0,
    device: DEVICE,
    licenses: {
      valid: good,
      noEnd: licence({ until: null, id: lid2 }),
      starter: licence({ plan: "starter", id: "55555555-5555-4555-8555-555555555555" }),
      endsEarly: licence({ until: new Date(T0 + 3 * DAY), id: "44444444-4444-4444-8444-444444444444" }),
      shortGrace: issueLicense({ ...base, settings: { ...SETTINGS, graceDays: 1 } }, SERVER).token,
      forgedKey: licence({}, ATTACKER),
      upgradedAfterSigning: edit(licence({ plan: "lite" }), { plan: "pro" }),
      extendedAfterSigning: edit(good, { exp: T0 + 3650 * DAY, until: null }),
      badPlan: licence({ plan: "enterprise" as never }),
      freePlan: licence({ plan: "free" as never }),
      otherDevice: licence({ deviceId: "device-bbbbbbbbbbbbbbbb" }),
      fromTicketSignature: `WCL1.${body(good)}.${ticketSignature(body(good), SERVER)}`,
    },
    revocations: {
      listsValid: signRevocations([base.id], SERVER, T0),
      listsOther: signRevocations([lid2], SERVER, T0),
      empty: signRevocations([], SERVER, T0),
      forged: signRevocations([], ATTACKER, T0),
    },
    revokedLicenceId: base.id,
    tickets: {
      localSigned: `${ticketBody}.hmac-not-checked-by-the-engine.${ticketSignature(ticketBody, SERVER)}`,
      localForged: `${ticketBody}.hmac-not-checked-by-the-engine.${ticketSignature(ticketBody, ATTACKER)}`,
      hmacOnly: `${ticketBody}.hmac-not-checked-by-the-engine`,
      editedAfterSigning: `${Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(ticketBody, "base64url").toString()), resolution: "4k" })).toString("base64url")}.x.${ticketSignature(ticketBody, SERVER)}`,
      ticketBody,
    },
  };
}

test("the engine's test vectors match what this code signs", () => {
  const fresh = JSON.stringify(vectors(), null, 2) + "\n";
  if (process.env.WRITE_LICENSE_VECTORS) writeFileSync(FIXTURE, fresh);
  assert.equal(readFileSync(FIXTURE, "utf8").replace(/\r\n/g, "\n"), fresh, "run with WRITE_LICENSE_VECTORS=1 to regenerate backend/tests/fixtures/license_vectors.json");
});
