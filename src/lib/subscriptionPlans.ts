import { PLANS, type PlanKey } from "./credits.ts";
import { TIERS, type Tier } from "./entitlements.ts";

// The parts of the subscription model (src/lib/subscription.ts) that the
// browser needs too, kept free of server-only imports.

export type SubscriptionStatus = "active" | "canceled" | "past_due" | "paused" | "trialing";

/** A subscription that still bills: a new checkout would start a second one. */
export const isLiveStatus = (status: string | null | undefined) =>
  status === "active" || status === "past_due" || status === "trialing";

/** The account's subscription as the pricing and profile pages show it. */
export interface SubscriptionInfo {
  /** The plan it renews as. */
  plan: PlanKey;
  /** The plan the current period was paid as: differs from `plan` while a
   * move to a lower plan waits for the renewal. */
  paidPlan: PlanKey;
  status: SubscriptionStatus;
  /** When a scheduled cancellation ends it; null while it renews. */
  cancelAt: string | null;
  /** Next billing date; null once cancelled. */
  renewsAt: string | null;
}

const tierIndex = (plan: PlanKey) => TIERS.indexOf(PLANS[plan].tier as Tier);
const isYearly = (plan: PlanKey) => PLANS[plan].period === "year";

/** How a subscription moves from one plan to another:
 * - "now": a higher tier, or monthly to yearly. Paddle charges the
 *   prorated difference today and the new plan starts at once.
 * - "atRenewal": a lower tier on the same billing cycle. The current plan
 *   runs to the end of the period already paid for, then renews as the new one.
 * - "blocked": yearly to monthly. Paddle can only change the billing cycle
 *   immediately, which would throw away the rest of the paid year, so the
 *   customer turns renewal off and picks a monthly plan once the year ends.
 * - "revert": back to the plan this period was paid as, while a move to a
 *   lower plan is waiting: the waiting move is dropped, nothing is charged.
 * - "same": nothing to change. */
export type ChangeKind = "now" | "atRenewal" | "blocked" | "revert" | "same";

export function changeKind(from: PlanKey, to: PlanKey): ChangeKind {
  if (from === to) return "same";
  if (isYearly(from) && !isYearly(to)) return "blocked";
  if (isYearly(to) && !isYearly(from)) return "now";
  return tierIndex(to) > tierIndex(from) ? "now" : "atRenewal";
}

/** changeKind for a subscription, measured from the plan its current
 * period was paid as (what the customer has now), not one it is waiting
 * to move to. */
export function planChange(sub: Pick<SubscriptionInfo, "plan" | "paidPlan">, to: PlanKey): ChangeKind {
  if (to === sub.plan) return "same";
  if (to === sub.paidPlan) return "revert";
  return changeKind(sub.paidPlan, to);
}

/** The smallest saving of a yearly plan over twelve monthly payments, in
 * whole percent, for the "Save N%+" badge. */
export const YEARLY_SAVING_PERCENT = Math.min(
  ...(["lite", "starter", "pro"] as const).map((k) =>
    Math.round((1 - PLANS[`${k}_yearly`].usdCents / (12 * PLANS[k].usdCents)) * 100)
  )
);
