import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { checkRateLimit, rateLimitKeyFor } from "@/lib/rateLimit";
import { PLANS, type PlanKey } from "@/lib/credits";
import {
  cancelSubscription,
  changeSubscriptionPrice,
  createPortalSession,
  PaddleError,
  priceIdFor,
  removeScheduledChange,
  type PaddleSubscription,
} from "@/lib/paddle";
import {
  applySubscription,
  planChange,
  SUBSCRIPTION_COLUMNS,
  SUBSCRIPTION_PLANS,
  subscriptionInfo,
  type SubscriptionColumns,
} from "@/lib/subscription";

type Action = "portal" | "cancel" | "resume" | "change";
const ACTIONS: Action[] = ["portal", "cancel", "resume", "change"];

/** Manages the signed-in account's Paddle subscription (src/lib/subscription.ts):
 * - portal: a link into Paddle's customer portal (invoices, payment method)
 * - cancel: turns renewal off; the plan lasts to the end of the paid period
 * - resume: turns renewal back on before that date
 * - change: moves to another plan ({ plan }), now or at renewal (changeKind)
 * Every change is made through Paddle's API and mirrored onto the profile
 * from its answer, so the page shows it at once; the webhook keeps it in
 * sync afterwards and grants anything a charge pays for. */
export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Accounts aren't configured yet." }, { status: 501 });
  }
  // Same-origin only: these calls can charge the saved card.
  const origin = request.headers.get("origin");
  if (origin && origin !== request.nextUrl.origin && origin !== process.env.NEXT_PUBLIC_SITE_URL) {
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  if (!(await checkRateLimit(`${rateLimitKeyFor(request, user.id)}:subscription`, 10, 10 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many attempts. Try again in a few minutes." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const action = body?.action as Action | undefined;
  if (!action || !ACTIONS.includes(action)) return NextResponse.json({ error: "Unknown action." }, { status: 400 });

  const admin = createServiceClient();
  const readProfile = async () =>
    (
      await admin
        .from("profiles")
        .select(`paddle_customer_id, ${SUBSCRIPTION_COLUMNS}`)
        .eq("id", user.id)
        .single()
    ).data as (SubscriptionColumns & { paddle_customer_id: string | null }) | null;

  const profile = await readProfile();
  const info = subscriptionInfo(profile);
  const subscriptionId = profile?.paddle_subscription_id;
  if (!info || !subscriptionId) {
    return NextResponse.json({ error: "This account has no active subscription." }, { status: 404 });
  }

  try {
    if (action === "portal") {
      if (!profile.paddle_customer_id) {
        return NextResponse.json({ error: "This account has no billing profile yet." }, { status: 404 });
      }
      const portal = await createPortalSession(profile.paddle_customer_id, [subscriptionId]);
      return NextResponse.json({ url: portal.overview });
    }

    let sub: PaddleSubscription;
    if (action === "cancel") {
      if (info.cancelAt) return NextResponse.json({ subscription: info });
      sub = await cancelSubscription(subscriptionId);
    } else if (action === "resume") {
      if (!info.cancelAt) return NextResponse.json({ subscription: info });
      sub = await removeScheduledChange(subscriptionId);
    } else {
      const plan = body?.plan as PlanKey | undefined;
      if (!plan || !SUBSCRIPTION_PLANS.includes(plan)) return NextResponse.json({ error: "Unknown plan." }, { status: 400 });
      const kind = planChange(info, plan);
      if (kind === "same") return NextResponse.json({ subscription: info });
      if (kind === "blocked") {
        return NextResponse.json(
          {
            error:
              "A yearly plan can't switch to monthly before the year ends. Turn renewal off from your profile, then choose a monthly plan once the year is over.",
          },
          { status: 409 }
        );
      }
      if (info.status === "past_due") {
        return NextResponse.json(
          { error: "Your last payment didn't go through. Update your payment method from your profile, then try again." },
          { status: 409 }
        );
      }
      const priceId = priceIdFor(plan);
      if (!priceId) {
        return NextResponse.json({ error: `Checkout isn't configured for this plan yet - set PADDLE_PRICE_${plan.toUpperCase()}.` }, { status: 501 });
      }
      // Changing plan means keeping the subscription: undo a pending cancel first.
      if (info.cancelAt) await removeScheduledChange(subscriptionId);
      // A move to a lower plan may be waiting. Paddle prorates from the
      // subscription's current price, so put back the price this period
      // was paid at before charging a difference from it.
      if (kind === "now" && info.plan !== info.paidPlan) {
        const paidPrice = priceIdFor(info.paidPlan);
        if (paidPrice) await changeSubscriptionPrice(subscriptionId, paidPrice, "full_next_billing_period");
      }
      sub = await changeSubscriptionPrice(subscriptionId, priceId, kind === "now" ? "prorated_immediately" : "full_next_billing_period");
      await applySubscription(admin, sub, sub.updated_at, user.id);
      return NextResponse.json({ subscription: subscriptionInfo(await readProfile()), kind, label: PLANS[plan].label });
    }

    await applySubscription(admin, sub, sub.updated_at, user.id);
    return NextResponse.json({ subscription: subscriptionInfo(await readProfile()) });
  } catch (e) {
    console.error(`Subscription ${action} failed`, e);
    const message =
      e instanceof PaddleError
        ? e.code === "subscription_update_transaction_failed" || e.status === 402
          ? "The payment for the new plan didn't go through, so nothing changed. Check your payment method and try again."
          : `Paddle refused the change: ${e.message}`
        : "Could not reach the billing service. Try again in a moment.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
