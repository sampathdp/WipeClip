// Run with: npm run desktop:test:js
import assert from "node:assert/strict";
import { test } from "node:test";
import { changeKind, isLiveStatus, planChange, YEARLY_SAVING_PERCENT } from "../../src/lib/subscriptionPlans.ts";

test("moving up a tier or to yearly starts now", () => {
  assert.equal(changeKind("lite", "starter"), "now");
  assert.equal(changeKind("lite", "pro"), "now");
  assert.equal(changeKind("starter_yearly", "pro_yearly"), "now");
  assert.equal(changeKind("lite", "lite_yearly"), "now");
  assert.equal(changeKind("lite", "pro_yearly"), "now");
  // A cycle change can only happen at once in Paddle, even to a lower tier.
  assert.equal(changeKind("pro", "lite_yearly"), "now");
});

test("moving down a tier on the same cycle waits for the renewal", () => {
  assert.equal(changeKind("pro", "starter"), "atRenewal");
  assert.equal(changeKind("starter", "lite"), "atRenewal");
  assert.equal(changeKind("pro_yearly", "lite_yearly"), "atRenewal");
});

test("yearly to monthly is refused and the same plan is no change", () => {
  assert.equal(changeKind("lite_yearly", "lite"), "blocked");
  assert.equal(changeKind("lite_yearly", "pro"), "blocked");
  assert.equal(changeKind("starter", "starter"), "same");
});

test("only billing subscriptions count as live", () => {
  for (const s of ["active", "past_due", "trialing"]) assert.equal(isLiveStatus(s), true);
  for (const s of ["canceled", "paused", null, undefined]) assert.equal(isLiveStatus(s), false);
});

test("the yearly saving badge is a sensible whole percent", () => {
  assert.ok(Number.isInteger(YEARLY_SAVING_PERCENT));
  assert.ok(YEARLY_SAVING_PERCENT >= 20 && YEARLY_SAVING_PERCENT <= 60, `got ${YEARLY_SAVING_PERCENT}`);
});

test("plan changes are measured from the plan this period was paid as", () => {
  // Pro paid, Lite waiting for the renewal.
  const waiting = { plan: "lite" as const, paidPlan: "pro" as const };
  assert.equal(planChange(waiting, "lite"), "same");
  assert.equal(planChange(waiting, "pro"), "revert");
  assert.equal(planChange(waiting, "starter"), "atRenewal");
  assert.equal(planChange(waiting, "pro_yearly"), "now");
  const settled = { plan: "starter" as const, paidPlan: "starter" as const };
  assert.equal(planChange(settled, "pro"), "now");
  assert.equal(planChange(settled, "lite"), "atRenewal");
});
