import type { SupabaseClient } from "@supabase/supabase-js";
import { PLANS, type PlanKey } from "./credits";
import { planForPriceId, subscriptionPriceIds, type PaddleSubscription } from "./paddle";
import { revokeLicenses } from "./licenseService";
import { isLiveStatus, type SubscriptionInfo, type SubscriptionStatus } from "./subscriptionPlans";

export { changeKind, isLiveStatus, planChange, type ChangeKind, type SubscriptionInfo } from "./subscriptionPlans";

// Paddle subscriptions. Lite, Starter and Pro are monthly or yearly
// subscriptions that Paddle renews on its own. Access is
// still granted the pass way, through profiles.plan and plan_expires_at:
// each paid billing period sets the expiry to the end of that period plus
// GRACE_DAYS (grant_subscription_period in supabase/schema.sql). A renewal
// that fails is retried by Paddle meanwhile; one that never succeeds runs
// out on its own, with no job needed to end it.

/** Days of access past the end of a billing period, while Paddle retries a failed renewal. */
export const GRACE_DAYS = 3;

/** The plans sold as subscriptions through Paddle. */
export const SUBSCRIPTION_PLANS = (Object.keys(PLANS) as PlanKey[]).filter((k) => PLANS[k].tier !== null);

export const SUBSCRIPTION_COLUMNS =
  "paddle_subscription_id, paddle_subscription_status, paddle_subscription_plan, paddle_subscription_paid_plan, paddle_subscription_cancel_at, paddle_subscription_renews_at";

export interface SubscriptionColumns {
  paddle_subscription_id: string | null;
  paddle_subscription_status: string | null;
  paddle_subscription_plan: string | null;
  paddle_subscription_paid_plan: string | null;
  paddle_subscription_cancel_at: string | null;
  paddle_subscription_renews_at: string | null;
}

const isPlan = (p: string | null | undefined): p is PlanKey => !!p && Object.hasOwn(PLANS, p) && PLANS[p as PlanKey].tier !== null;

/** The live subscription recorded on a profile, or null. */
export function subscriptionInfo(profile: Partial<SubscriptionColumns> | null | undefined): SubscriptionInfo | null {
  if (!profile?.paddle_subscription_id || !isLiveStatus(profile.paddle_subscription_status)) return null;
  const plan = profile.paddle_subscription_plan;
  if (!isPlan(plan)) return null;
  const paid = profile.paddle_subscription_paid_plan;
  return {
    plan,
    paidPlan: isPlan(paid) ? paid : plan,
    status: profile.paddle_subscription_status as SubscriptionStatus,
    cancelAt: profile.paddle_subscription_cancel_at ?? null,
    renewsAt: profile.paddle_subscription_renews_at ?? null,
  };
}

/** End of a paid period plus grace: when access runs out if nothing renews it. */
export function accessUntil(periodEndsAt: string | Date): string {
  return new Date(new Date(periodEndsAt).getTime() + GRACE_DAYS * 86_400_000).toISOString();
}

/** Mirrors a Paddle subscription onto the account it belongs to: from a
 * subscription.* webhook, or from the API's answer to a change made here.
 * `at` is when that state was true (the event's occurred_at, or the
 * subscription's updated_at); an older state than the one recorded is
 * ignored, since webhooks can arrive out of order. A cancelled or paused
 * subscription ends the tier it granted now rather than at the end of the
 * grace period. Returns the user id it was applied to, or null. */
export async function applySubscription(
  admin: SupabaseClient,
  sub: PaddleSubscription,
  at: string,
  userIdHint?: string | null
): Promise<string | null> {
  const select = `id, paddle_customer_id, plan, plan_expires_at, paddle_subscription_event_at, ${SUBSCRIPTION_COLUMNS}`;
  type Row = SubscriptionColumns & {
    id: string;
    paddle_customer_id: string | null;
    plan: string;
    plan_expires_at: string | null;
    paddle_subscription_event_at: string | null;
  };

  let { data: profile } = (await admin.from("profiles").select(select).eq("paddle_subscription_id", sub.id).maybeSingle()) as {
    data: Row | null;
  };
  if (!profile && userIdHint) {
    ({ data: profile } = (await admin.from("profiles").select(select).eq("id", userIdHint).maybeSingle()) as { data: Row | null });
    // The hint comes from custom_data set by our own checkout, but the
    // customer must still match once the account has one.
    if (profile?.paddle_customer_id && profile.paddle_customer_id !== sub.customer_id) profile = null;
  }
  if (!profile) return null;

  if (profile.paddle_subscription_id && profile.paddle_subscription_id !== sub.id) {
    // Another subscription is recorded. Only a live one replaces it (the
    // account subscribed again after the old one ended); a late event for
    // an old subscription changes nothing.
    if (!isLiveStatus(sub.status)) return null;
  } else if (profile.paddle_subscription_event_at && new Date(profile.paddle_subscription_event_at) > new Date(at)) {
    return null;
  }

  const plan = subscriptionPriceIds(sub)
    .map((id) => planForPriceId(id, SUBSCRIPTION_PLANS))
    .find((p): p is PlanKey => p !== null);
  const ended = sub.status === "canceled" || sub.status === "paused";

  await admin
    .from("profiles")
    .update({
      paddle_subscription_id: sub.id,
      paddle_subscription_status: sub.status,
      paddle_subscription_plan: plan ?? profile.paddle_subscription_plan,
      paddle_subscription_cancel_at: sub.scheduled_change?.action === "cancel" ? sub.scheduled_change.effective_at : null,
      paddle_subscription_renews_at: ended ? null : sub.next_billed_at,
      paddle_subscription_event_at: at,
      ...(sub.customer_id && !profile.paddle_customer_id ? { paddle_customer_id: sub.customer_id } : {}),
      // The grace period is for renewals Paddle is still retrying; once
      // the subscription has ended there is nothing left to wait for.
      ...(ended && profile.plan_expires_at && new Date(profile.plan_expires_at) > new Date()
        ? { plan_expires_at: new Date().toISOString() }
        : {}),
    })
    .eq("id", profile.id);
  // A cancelled or paused plan ends now (above), so do its desktop licences.
  if (ended) await revokeLicenses(admin, profile.id, `subscription_${sub.status}`);
  return profile.id;
}
