import { NextRequest, NextResponse } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createServiceClient } from "@/lib/supabase/server";
import { clientIp } from "@/lib/clientIp";
import {
  constructWebhookEvent,
  getSubscription,
  isPaddleWebhookIp,
  paddleEnvironment,
  planForPriceId,
  priceIdFor,
  transactionPriceIds,
  type PaddleAdjustment,
  type PaddleSubscription,
  type PaddleTransaction,
} from "@/lib/paddle";
import { PLANS, type PlanKey } from "@/lib/credits";
import { accessUntil, applySubscription, SUBSCRIPTION_PLANS } from "@/lib/subscription";
import { revokeLicenses } from "@/lib/licenseService";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The address the delivery came from: the real sender even with
 * Cloudflare in front (see src/lib/clientIp.ts). PADDLE_WEBHOOK_IP_HEADER,
 * if set, names a header to read instead, for other proxies. */
function sourceIp(request: NextRequest): string | null {
  const header = process.env.PADDLE_WEBHOOK_IP_HEADER?.trim();
  if (!header) return clientIp(request.headers);
  return request.headers.get(header)?.split(",")[0].trim() || null;
}

export async function POST(request: NextRequest) {
  // Trimmed: a secret pasted into Vercel with a trailing space or newline
  // would otherwise never match any signature.
  const secret = process.env.PADDLE_WEBHOOK_SECRET?.trim();
  const environment = paddleEnvironment();
  if (!secret || !environment) {
    // Fails closed: without a configured secret we cannot verify the
    // request came from Paddle, so refuse rather than trust it.
    return NextResponse.json({ error: "Paddle webhook not configured." }, { status: 501 });
  }

  const ip = sourceIp(request);
  if (!(await isPaddleWebhookIp(ip, environment))) {
    console.warn(`Paddle webhook rejected: ${ip ?? "no IP"} is not one of Paddle's ${environment} webhook IPs.`);
    return NextResponse.json({ error: "Forbidden." }, { status: 403 });
  }

  const rawBody = await request.text();
  const verified = constructWebhookEvent(rawBody, request.headers.get("paddle-signature"), secret);
  if ("error" in verified) {
    console.warn("Paddle webhook rejected:", verified.error);
    return NextResponse.json({ error: verified.error }, { status: 400 });
  }
  const { event } = verified;

  if (event.event_type === "adjustment.created" || event.event_type === "adjustment.updated") {
    return handleAdjustment(event.data as unknown as PaddleAdjustment);
  }

  if (event.event_type.startsWith("subscription.")) {
    return handleSubscriptionEvent(event.data as unknown as PaddleSubscription, event.occurred_at);
  }

  if (event.event_type !== "transaction.completed") {
    // Only completed transactions grant anything; acknowledge the rest so
    // Paddle doesn't retry them.
    return NextResponse.json({ ok: true, skipped: event.event_type });
  }

  const txn = event.data;
  // A subscription's own transactions: checked before the order reference,
  // since a renewal may carry the custom_data (and so the order id) of the
  // checkout that started the subscription.
  if (txn.subscription_id && (txn.origin === "subscription_recurring" || txn.origin === "subscription_update")) {
    return handleSubscriptionPayment(txn);
  }
  if (txn.subscription_id && txn.origin?.startsWith("subscription_")) {
    // A payment method change or a one-off charge: nothing to grant.
    return NextResponse.json({ ok: true, skipped: `transaction ${txn.origin}` });
  }

  const orderId = txn.custom_data?.order_id;
  if (typeof orderId !== "string" || !UUID_RE.test(orderId)) {
    // Not created through /api/checkout (e.g. a payment link made in the
    // dashboard) - no account to credit, so acknowledge and move on.
    return NextResponse.json({ ok: true, skipped: "no order reference" });
  }

  const supabase = createServiceClient();
  const { data: order } = await supabase
    .from("payment_orders")
    .select("id, user_id, plan, credits, provider")
    .eq("id", orderId)
    .single();

  if (!order || order.provider !== "paddle") {
    return NextResponse.json({ ok: true, skipped: "unknown order" });
  }

  const def = Object.hasOwn(PLANS, order.plan) ? PLANS[order.plan as keyof typeof PLANS] : null;
  const expectedPrice = def ? priceIdFor(order.plan as keyof typeof PLANS) : undefined;
  if (!expectedPrice || !transactionPriceIds(txn).includes(expectedPrice)) {
    // The price is set server side when the transaction is created, so this
    // should never happen - refuse to grant rather than give away a plan.
    return NextResponse.json({ error: "Transaction price does not match the order's plan." }, { status: 422 });
  }

  // Keyed on the transaction, not the event, so a transaction delivered
  // under two event ids still grants once. A recurring price starts a
  // subscription: the tier runs to the end of the first billing period
  // (plus grace) and each renewal extends it. A one-time price is a
  // pass: the tier for the plan's days.
  const subscriptionId = def?.tier ? (txn.subscription_id ?? null) : null;
  const { error } = subscriptionId
    ? await supabase.rpc("grant_subscription_period", {
        p_user_id: order.user_id,
        p_amount: order.credits,
        p_event_id: `paddle:${txn.id}`,
        p_plan: def!.tier,
        p_until: accessUntil(txn.billing_period?.ends_at ?? new Date(Date.now() + (def!.days ?? 30) * 86_400_000)),
      })
    : await supabase.rpc("grant_paid_credits", {
        p_user_id: order.user_id,
        p_amount: order.credits,
        p_event_id: `paddle:${txn.id}`,
        p_plan: def?.tier ?? null,
        p_plan_days: def?.days ?? null,
      });
  if (error) {
    // Non-2xx makes Paddle retry; the grant is idempotent on the id.
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // The order was recorded in USD, but a buyer in a country with a local
  // price override pays in that currency - keep what was actually charged.
  const grandTotal = Number(txn.details?.totals?.grand_total);
  await supabase
    .from("payment_orders")
    .update({
      status: "paid",
      payment_id: txn.id,
      paid_at: new Date().toISOString(),
      ...(subscriptionId ? { paddle_subscription_id: subscriptionId } : {}),
      ...(txn.currency_code && Number.isInteger(grandTotal) ? { currency: txn.currency_code, amount_cents: grandTotal } : {}),
    })
    .eq("id", order.id);

  // Record the new subscription on the account at once, so the pricing and
  // profile pages know about it even before subscription.created arrives
  // (that event then fills in the rest).
  if (subscriptionId) {
    const { data: profile } = await supabase.from("profiles").select("paddle_subscription_id").eq("id", order.user_id).single();
    await supabase
      .from("profiles")
      .update(
        profile && profile.paddle_subscription_id !== subscriptionId
          ? {
              paddle_subscription_id: subscriptionId,
              paddle_subscription_status: "active",
              paddle_subscription_plan: order.plan,
              paddle_subscription_paid_plan: order.plan,
              paddle_subscription_cancel_at: null,
              paddle_subscription_renews_at: txn.billing_period?.ends_at ?? null,
              paddle_subscription_event_at: null,
            }
          : { paddle_subscription_paid_plan: order.plan }
      )
      .eq("id", order.user_id);
  }

  // Remembered so later checkouts reuse the same Paddle customer and
  // Paddle.js can pass it to Retain as pwCustomer.
  if (txn.customer_id) {
    await supabase
      .from("profiles")
      .update({ paddle_customer_id: txn.customer_id })
      .eq("id", order.user_id)
      .is("paddle_customer_id", null);
  }

  return NextResponse.json({ ok: true });
}

/** subscription.created / updated / activated / canceled / past_due /
 * paused / resumed: keeps the account's copy of the subscription current
 * (src/lib/subscription.ts). Access itself comes from the payments. */
async function handleSubscriptionEvent(sub: PaddleSubscription, occurredAt: string) {
  if (!sub?.id) return NextResponse.json({ ok: true, skipped: "no subscription" });
  const hint = sub.custom_data?.user_id;
  const userId = await applySubscription(
    createServiceClient(),
    sub,
    occurredAt,
    typeof hint === "string" && UUID_RE.test(hint) ? hint : null
  );
  return NextResponse.json({ ok: true, ...(userId ? {} : { skipped: "no matching account" }) });
}

/** The account a subscription belongs to: the one it's recorded on, or
 * the user id our checkout put in its custom_data (with the customer
 * matching, once the account has one). */
async function subscriptionOwner(supabase: SupabaseClient, txn: PaddleTransaction): Promise<string | null> {
  const subscriptionId = txn.subscription_id!;
  const { data: recorded } = await supabase.from("profiles").select("id").eq("paddle_subscription_id", subscriptionId).maybeSingle();
  if (recorded) return recorded.id;
  const sub = await getSubscription(subscriptionId);
  const hint = sub.custom_data?.user_id;
  if (typeof hint !== "string" || !UUID_RE.test(hint)) return null;
  const { data: profile } = await supabase.from("profiles").select("id, paddle_customer_id").eq("id", hint).maybeSingle();
  if (!profile || (profile.paddle_customer_id && profile.paddle_customer_id !== sub.customer_id)) return null;
  return profile.id;
}

/** A renewal (subscription_recurring) or a plan change charged now
 * (subscription_update): records the payment as an order and grants the
 * period. A renewal grants the plan's credits; an upgrade grants the
 * difference between the new plan's credits and those of the plan the
 * subscription last paid for, so moving up mid-period doesn't hand out a
 * second full allowance. */
async function handleSubscriptionPayment(txn: PaddleTransaction) {
  const supabase = createServiceClient();
  const plan = transactionPriceIds(txn)
    .map((id) => planForPriceId(id, SUBSCRIPTION_PLANS))
    .find((p): p is PlanKey => p !== null);
  if (!plan) {
    console.error(`Paddle subscription payment ${txn.id} is for a price that isn't a plan.`);
    return NextResponse.json({ ok: true, skipped: "unknown price" });
  }

  let userId: string | null;
  try {
    userId = await subscriptionOwner(supabase, txn);
  } catch (e) {
    // Paddle unreachable: retry later rather than lose the renewal.
    console.error("Could not look up the Paddle subscription", e);
    return NextResponse.json({ error: "Could not look up the subscription." }, { status: 500 });
  }
  if (!userId) {
    console.error(`Paddle subscription payment ${txn.id} (${txn.subscription_id}) matches no account.`);
    return NextResponse.json({ ok: true, skipped: "no matching account" });
  }

  const def = PLANS[plan];
  let credits: number = def.credits;
  if (txn.origin === "subscription_update") {
    const { data: last } = await supabase
      .from("payment_orders")
      .select("plan")
      .eq("paddle_subscription_id", txn.subscription_id!)
      .eq("status", "paid")
      .neq("payment_id", txn.id)
      .order("paid_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const before = last && Object.hasOwn(PLANS, last.plan) ? PLANS[last.plan as PlanKey].credits : 0;
    credits = Math.max(0, def.credits - before);
  }

  let periodEnd = txn.billing_period?.ends_at ?? null;
  if (!periodEnd) {
    try {
      periodEnd = (await getSubscription(txn.subscription_id!)).current_billing_period?.ends_at ?? null;
    } catch (e) {
      console.error("Could not look up the Paddle subscription", e);
      return NextResponse.json({ error: "Could not look up the subscription." }, { status: 500 });
    }
  }
  if (!periodEnd) periodEnd = new Date(Date.now() + (def.days ?? 30) * 86_400_000).toISOString();

  const { error } = await supabase.rpc("grant_subscription_period", {
    p_user_id: userId,
    p_amount: credits,
    p_event_id: `paddle:${txn.id}`,
    p_plan: def.tier,
    p_until: accessUntil(periodEnd),
  });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  // Paddle made this transaction, so there is no order from /api/checkout:
  // record one here, once per transaction, for the admin panel and refunds.
  const grandTotal = Number(txn.details?.totals?.grand_total);
  const paidAt = new Date().toISOString();
  const { error: orderError } = await supabase.from("payment_orders").upsert(
    {
      user_id: userId,
      plan,
      credits,
      provider: "paddle",
      status: "paid",
      checkout_id: txn.id,
      payment_id: txn.id,
      paid_at: paidAt,
      paddle_subscription_id: txn.subscription_id,
      amount_cents: Number.isInteger(grandTotal) ? grandTotal : def.usdCents,
      currency: txn.currency_code ?? "USD",
    },
    { onConflict: "checkout_id", ignoreDuplicates: true }
  );
  if (orderError) return NextResponse.json({ error: orderError.message }, { status: 500 });

  // What the account has paid for now; the pricing page measures plan
  // changes from it.
  await supabase
    .from("profiles")
    .update({ paddle_subscription_paid_plan: plan })
    .eq("id", userId)
    .eq("paddle_subscription_id", txn.subscription_id!);

  if (txn.customer_id) {
    await supabase.from("profiles").update({ paddle_customer_id: txn.customer_id }).eq("id", userId).is("paddle_customer_id", null);
  }
  return NextResponse.json({ ok: true });
}

/** A refund or chargeback on a purchase: takes back what it granted, so a
 * buyer can't pay, spend the credits, then get the money back and keep
 * them. Refunds arrive as adjustment.created (pending_approval) and then
 * adjustment.updated (approved); chargebacks arrive already approved. Only
 * an approved adjustment revokes anything, once per adjustment id. */
async function handleAdjustment(adj: PaddleAdjustment) {
  if (adj.action !== "refund" && adj.action !== "chargeback") {
    return NextResponse.json({ ok: true, skipped: `adjustment ${adj.action}` });
  }
  if (adj.status !== "approved") {
    return NextResponse.json({ ok: true, skipped: `adjustment ${adj.status}` });
  }

  const supabase = createServiceClient();
  const { data: order } = await supabase
    .from("payment_orders")
    .select("id, user_id, credits, amount_cents")
    .eq("provider", "paddle")
    .eq("payment_id", adj.transaction_id)
    .single();
  if (!order) {
    return NextResponse.json({ ok: true, skipped: "unknown transaction" });
  }

  // A partial refund takes back its share of the credits and leaves the
  // pass running; a full refund or any chargeback takes everything back.
  const full = adj.type !== "partial" || adj.action === "chargeback";
  const refunded = Number(adj.totals?.total);
  const credits =
    full || !Number.isFinite(refunded) || order.amount_cents <= 0
      ? order.credits
      : Math.min(order.credits, Math.ceil((order.credits * refunded) / order.amount_cents));

  const { error } = await supabase.rpc("revoke_paid_credits", {
    p_user_id: order.user_id,
    p_amount: credits,
    p_event_id: `paddle_adjustment:${adj.id}`,
    p_end_plan: full,
  });
  if (error) {
    // Non-2xx makes Paddle retry; the revoke is idempotent on the id.
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  if (full) {
    await supabase
      .from("payment_orders")
      .update({ status: adj.action === "chargeback" ? "charged_back" : "refunded" })
      .eq("id", order.id);
    // The refund ended the plan; end the desktop licences it paid for too,
    // so a running app drops to Free at its next check.
    await revokeLicenses(supabase, order.user_id, adj.action);
  }
  return NextResponse.json({ ok: true });
}
