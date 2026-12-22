// Run with: npm run desktop:test:js
// The desktop app's licence helpers (src/lib/platform/licenseState.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { isOfflineError, licenseAccount, licenseLooksLapsed, licenseNotice, parseStatus } from "../../src/lib/platform/licenseState.ts";

test("only an active or grace licence carries its tier; everything else is Free", () => {
  assert.equal(parseStatus({ enforced: true, status: "active", tier: "pro" }).tier, "pro");
  assert.equal(parseStatus({ enforced: true, status: "grace", tier: "starter" }).tier, "starter");
  for (const status of ["expired", "revoked", "invalid", "none"]) {
    assert.equal(parseStatus({ enforced: true, status, tier: "pro" }).tier, "free", status);
  }
});

test("an unexpected engine answer reads as no licence, never a paid plan", () => {
  for (const raw of [null, undefined, "pro", 7, [], {}, { status: "platinum", tier: "pro" }, { status: "active", tier: "enterprise" }]) {
    const s = parseStatus(raw);
    assert.equal(s.tier === "pro", false);
    assert.equal(s.enforced, false);
  }
});

test("the notice says what happened and what to do, in each downgrade case", () => {
  const at = (status: string, extra: object = {}) => parseStatus({ enforced: true, status, tier: "pro", ...extra });
  assert.match(licenseNotice(at("grace", { graceEnds: Date.UTC(2026, 11, 15) }), true, "en-GB")!, /Pro licence while offline.*15 December 2026/);
  assert.match(licenseNotice(at("expired"), true)!, /expired.*Free plan.*renew/);
  assert.match(licenseNotice(at("revoked"), true)!, /cancelled.*refund.*Free plan/);
  assert.match(licenseNotice(at("invalid"), true)!, /could not be verified.*Free plan/);
  assert.equal(licenseNotice(at("active"), true), null);
  assert.equal(licenseNotice(at("expired"), false), null, "a free user who never had a licence sees nothing");
  assert.equal(licenseNotice(parseStatus({ enforced: false, status: "expired" }), true), null, "development build: nothing enforced");
});

test("only a failed request counts as offline, not an answer from the site", () => {
  assert.equal(isOfflineError(new TypeError("Failed to fetch")), true);
  assert.equal(isOfflineError(new Error("plan_required")), false);
  assert.equal(isOfflineError(new DOMException("aborted", "AbortError")), false);
});

test("a licence's account is read for matching only", () => {
  const body = Buffer.from(JSON.stringify({ sub: "user-1" })).toString("base64url");
  assert.equal(licenseAccount(`WCL1.${body}.sig`), "user-1");
  for (const bad of [null, "", "WCL1.", "WCL1.!!!.x", "token", `WCL1.${Buffer.from("[]").toString("base64url")}.x`]) {
    assert.equal(licenseAccount(bad), null, String(bad));
  }
});

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
const token = (p: object) => `WCL1.${b64(p)}.sig`;

test("a healthy saved licence is left alone (the engine is not started for it)", () => {
  const now = 1_000_000;
  assert.equal(licenseLooksLapsed(null, null, now), false, "no licence: nothing to check");
  assert.equal(licenseLooksLapsed(token({ lid: "a", exp: now + 5, until: now + 10 }), null, now), false);
  assert.equal(licenseLooksLapsed(token({ lid: "a", exp: now + 5, until: null }), `WCR1.${b64({ lids: ["other"] })}.sig`, now), false);
});

test("a lapsed, ended or revoked licence is worth asking the engine about", () => {
  const now = 1_000_000;
  assert.equal(licenseLooksLapsed(token({ lid: "a", exp: now - 1, until: null }), null, now), true, "past its refresh deadline");
  assert.equal(licenseLooksLapsed(token({ lid: "a", exp: now + 5, until: now - 1 }), null, now), true, "paid period over");
  assert.equal(licenseLooksLapsed(token({ lid: "a", exp: now + 5, until: null }), `WCR1.${b64({ lids: ["a"] })}.sig`, now), true, "on the revocation list");
  assert.equal(licenseLooksLapsed("WCL1.!!!.x", null, now), true, "unreadable: the engine decides");
});
