import { NextRequest, NextResponse } from "next/server";
import { createClient, createServiceClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { PLANS, type PlanKey } from "@/lib/credits";
import { checkRateLimit, rateLimitKeyFor } from "@/lib/rateLimit";
import { effectivePlan } from "@/lib/plan";
import { TIER_LABELS, TIERS, toTier } from "@/lib/entitlements";
import { createTransaction, getClientToken, PaddleError, paddleEnvironment, priceIdFor } from "@/lib/paddle";
import { gatewayFor, visitorCountry } from "@/lib/checkoutGateway";
import { currentPromo, discounted, promoBlockedReason, promoFor } from "@/lib/promo";
import { edgeCountry, rememberCountry } from "@/lib/geo";
import { SUBSCRIPTION_COLUMNS, subscriptionInfo, type SubscriptionInfo } from "@/lib/subscription";

/** The pricing page's promotion code check (GET ?promo=CODE): the offer's
 * percent, plans and end date if the code is the live one, or why not. Only
 * a matching code reveals that a promotion exists. Signed-in visitors also
 * learn here whether they've already used it; checkout checks again. */
async function checkPromoCode(code: string | null) {
  type Result = {
    promo: { percent: number; plans: PlanKey[]; endsAt: string } | null;
    promoError: string | null;
  };
  if (!code?.trim() || !isSupabaseConfigured()) return { promo: null, promoError: null } satisfies Result;
  const admin = createServiceClient();
  const live = await currentPromo(admin);
  if (!live || live.code.toUpperCase() !== code.trim().toUpperCase()) {
    return { promo: null, promoError: "That code isn't valid or has expired." } satisfies Result;
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const blocked = user ? await promoBlockedReason(admin, live, user.id) : null;
  if (blocked) return { promo: null, promoError: blocked } satisfies Result;
  return {
    promo: { percent: live.percent, plans: live.plans, endsAt: live.endsAt.toISOString() },
    promoError: null,
  } satisfies Result;
}

/** Whether checkout is configured, and what Paddle.js needs to run it:
 * the public client token, the environment, the price ID of each plan (for
 * Paddle.PricePreview's localized prices), the visitor's country from the
 * edge's geo header - null when there is none, so Paddle detects it from the
 * IP instead - and, for Paddle Retain, the signed-in user's Paddle customer
 * ID (ctm_...), once a purchase has recorded it. Also the signed-in
 * account's live subscription, if any, so the page offers a plan change
 * instead of a second subscription. */
export async function GET(request: NextRequest) {
  const gateway = gatewayFor();
  const { promo, promoError } = await checkPromoCode(request.nextUrl.searchParams.get("promo"));
  if (gateway !== "paddle") return NextResponse.json({ gateway, paddle: null, promo, promoError, subscription: null });

  const priceIds: Partial<Record<PlanKey, string>> = {};
  for (const plan of Object.keys(PLANS) as PlanKey[]) {
    const id = priceIdFor(plan);
    if (id) priceIds[plan] = id;
  }

  let customerId: string | null = null;
  let subscription: SubscriptionInfo | null = null;
  if (isSupabaseConfigured()) {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (user) {
      const { data } = await supabase
        .from("profiles")
        .select(`paddle_customer_id, ${SUBSCRIPTION_COLUMNS}`)
        .eq("id", user.id)
        .single();
      customerId = data?.paddle_customer_id ?? null;
      subscription = subscriptionInfo(data);
    }
  }

  return NextResponse.json({
    gateway,
    promo,
    promoError,
    subscription,
    paddle: {
      clientToken: getClientToken(),
      environment: paddleEnvironment(),
      customerId,
      country: visitorCountry(request),
      priceIds,
    },
  });
}

export async function POST(request: NextRequest) {
  if (!isSupabaseConfigured()) {
    return NextResponse.json({ error: "Accounts aren't configured yet." }, { status: 501 });
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Sign in first." }, { status: 401 });
  }

  // 10 checkout attempts/10min/user - generous for legit retries after a
  // declined card, tight enough to stop scripted checkout-creation abuse.
  if (!(await checkRateLimit(`${rateLimitKeyFor(request, user.id)}:checkout`, 10, 10 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many attempts. Try again in a few minutes." }, { status: 429 });
  }

  const body = await request.json().catch(() => null);
  const plan = body?.plan as PlanKey | undefined;
  if (!plan || !Object.hasOwn(PLANS, plan)) {
    return NextResponse.json({ error: "Unknown plan." }, { status: 400 });
  }

  const gateway = gatewayFor();
  if (!gateway) {
    return NextResponse.json(
      { error: "Checkout isn't configured yet - set the PADDLE_* keys in the environment." },
      { status: 501 }
    );
  }
  const priceId = priceIdFor(plan);
  const { credits, usdCents, tier } = PLANS[plan];
  if (!priceId) {
    return NextResponse.json(
      { error: `Checkout isn't configured for this plan yet - set PADDLE_PRICE_${plan.toUpperCase()}.` },
      { status: 501 }
    );
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? request.nextUrl.origin;
  const admin = createServiceClient();
  // Where the buyer is as they press the pay button, kept on the order and
  // the account for the admin panel (Orders, Analytics).
  const country = edgeCountry(request.headers);
  await rememberCountry(admin, user.id, country, null);

  // grant_paid_credits switches the account to the purchased tier, so a
  // lower pass bought during an active higher one would cut it short.
  if (tier) {
    const { data: profile } = await admin
      .from("profiles")
      .select(`plan, plan_expires_at, ${SUBSCRIPTION_COLUMNS}`)
      .eq("id", user.id)
      .single();
    // A second checkout would start a second subscription billing next to
    // the first: plan changes go through /api/subscription instead.
    if (subscriptionInfo(profile)) {
      return NextResponse.json(
        { error: "You already have a subscription. Change its plan from the pricing page or your profile.", subscribed: true },
        { status: 409 }
      );
    }
    const current = profile ? toTier(effectivePlan(profile)) : "free";
    if (TIERS.indexOf(current) > TIERS.indexOf(tier)) {
      const name = TIER_LABELS[current];
      return NextResponse.json(
        { error: `You already have ${name}, which includes everything in ${TIER_LABELS[tier]}. Renew ${name} instead.` },
        { status: 409 }
      );
    }
  }

  // A promotion code from the pricing page (typed in, or from the newsletter
  // link). Checked here, never trusted from the browser: it must be the live
  // code, for this plan, and not already used by this account (once per
  // account). A used code is refused rather than silently charged in full,
  // so the buyer can remove it knowingly. Paddle needs its own discount
  // object, so without one the buyer pays the list price.
  let promo = await promoFor(admin, plan, body?.promo);
  if (promo && !promo.paddleDiscountId) promo = null;
  if (promo) {
    const blocked = await promoBlockedReason(admin, promo, user.id);
    if (blocked) return NextResponse.json({ error: blocked, promoBlocked: true }, { status: 409 });
  }
  const chargeUsdCents = promo ? discounted(usdCents, promo.percent) : usdCents;

  // The order is recorded here first and its id travels with the checkout
  // (Paddle's custom_data.order_id). The webhook reads it back to find which
  // account to credit and how much - the plan, credits and price are fixed
  // now, server side, never taken from anything the browser sends.
  const { data: order, error: orderError } = await admin
    .from("payment_orders")
    .insert({
      user_id: user.id,
      plan,
      credits,
      provider: gateway,
      promo_code: promo?.code ?? null,
      country,
      amount_cents: chargeUsdCents,
      currency: "USD",
    })
    .select("id")
    .single();

  if (orderError || !order) {
    return NextResponse.json({ error: "Could not record the order." }, { status: 500 });
  }

  try {
    const { data: profile } = await admin.from("profiles").select("paddle_customer_id").eq("id", user.id).single();
    const txn = await createTransaction({
      priceId: priceId!,
      customData: { order_id: order.id, user_id: user.id },
      customerId: profile?.paddle_customer_id,
      discountId: promo?.paddleDiscountId,
    });
    await admin.from("payment_orders").update({ checkout_id: txn.id }).eq("id", order.id);
    // Paddle.js opens this in its overlay; the email prefills the checkout
    // when Paddle doesn't already know the customer.
    return NextResponse.json({
      paddle: {
        transactionId: txn.id,
        email: profile?.paddle_customer_id ? null : (user.email ?? null),
        successUrl: `${siteUrl}/welcome?plan=${plan}`,
      },
    });
  } catch (e) {
    await admin.from("payment_orders").update({ status: "failed" }).eq("id", order.id);
    console.error("Paddle transaction creation failed", e);
    const message =
      e instanceof PaddleError
        ? `Paddle checkout creation failed: ${e.message}${e.code ? ` [${e.code}]` : ""}`
        : "Paddle checkout creation failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
