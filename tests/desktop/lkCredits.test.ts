// Run with: npm run desktop:test:js
import assert from "node:assert/strict";
import { test } from "node:test";
import { creditsFor, PLANS } from "../../src/lib/credits.ts";

test("Sri Lankan Lite grants fewer credits than the Paddle plan", () => {
  assert.equal(creditsFor("lite", "paddle"), PLANS.lite.credits);
  assert.ok(creditsFor("lite", "payments_lk") < PLANS.lite.credits);
  assert.equal(creditsFor("starter", "payments_lk"), PLANS.starter.credits);
});

test("monthly Lite in rupees is no cheaper per credit than the credit pack", () => {
  const packPerCredit = PLANS.payg.amountCents / PLANS.payg.credits;
  const litePerCredit = PLANS.lite.amountCents / creditsFor("lite", "payments_lk");
  assert.ok(litePerCredit >= packPerCredit, `${litePerCredit} < ${packPerCredit}`);
});
