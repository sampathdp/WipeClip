"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { initializePaddle, type Paddle } from "@paddle/paddle-js";
import { creditsFor, formatCleanupLimit, formatLkr, FREE_DAILY_CREDITS, MAX_CLEANUP_SECONDS, PLANS, type PlanKey } from "@/lib/credits";
import { FEATURE_TIER, LOOK_COUNTS, TIER_LIMITS, TIERS as TIER_ORDER, tierAtLeast, toTier, type Tier } from "@/lib/entitlements";
import { createClient } from "@/lib/supabase/client";
import { landingPagePath, trackEvent } from "@/lib/analytics";
import { AI_CLEANUP_ENABLED } from "@/lib/features";
import { TRIAL_DAYS } from "@/lib/launch";
import { confirmAction } from "@/lib/platform";
import { planChange, YEARLY_SAVING_PERCENT, type SubscriptionInfo } from "@/lib/subscriptionPlans";
import { useI18n, useLocaleHref } from "@/i18n/client";
import { fmt } from "@/i18n/format";
import { rich } from "@/i18n/rich";
import type { ClientMessages } from "@/i18n/types";

type Billing = "month" | "year";
type CreditGateway = Parameters<typeof creditsFor>[1];

/** GET /api/checkout - which checkout this visitor gets (decided server
 * side by country) and, for Paddle, what Paddle.js needs. */
type CheckoutConfig = {
  gateway: "payments_lk" | "paddle" | null;
  paddle: {
    clientToken: string;
    environment: "sandbox" | "production";
    customerId: string | null;
    /** ISO country from the edge's geo header; null lets Paddle detect it from the IP. */
    country: string | null;
    priceIds: Partial<Record<PlanKey, string>>;
  } | null;
  /** The promotion behind the code sent as ?promo= (src/lib/promo.ts), if it is valid for this visitor. */
  promo: { percent: number; plans: PlanKey[]; endsAt: string } | null;
  /** Why the code sent as ?promo= can't be used (invalid, expired, already used). */
  promoError: string | null;
  /** The signed-in account's live Paddle subscription: plan cards then
   * offer a change of plan instead of a second checkout. */
  subscription: SubscriptionInfo | null;
};

const PROMO_STORAGE_KEY = "wc_promo";

/** A code typed into the pricing page, or from the newsletter link
 * (?promo=CODE). Kept in localStorage so it survives the sign-in round
 * trip; the server decides whether it applies (once per account). */
function rememberPromoCode(code: string | null) {
  try {
    if (code) localStorage.setItem(PROMO_STORAGE_KEY, code);
    else localStorage.removeItem(PROMO_STORAGE_KEY);
  } catch {}
}

function readPromoCode(): string | null {
  const fromUrl = new URLSearchParams(window.location.search).get("promo")?.trim().slice(0, 40);
  try {
    if (fromUrl) localStorage.setItem(PROMO_STORAGE_KEY, fromUrl);
    return fromUrl || localStorage.getItem(PROMO_STORAGE_KEY);
  } catch {
    return fromUrl || null;
  }
}

let paddleLoad: Promise<Paddle> | null = null;

/** loadPaddle's error message, shown translated (see buy). */
const CHECKOUT_LOAD_FAILED = "checkout_load_failed";

/** Loads and initializes Paddle.js once per page, in the environment the
 * server names (never defaulted here). pwCustomer is the signed-in user's
 * Paddle customer ID (ctm_...), for Paddle Retain - never our own user id
 * or email. */
function loadPaddle(config: NonNullable<CheckoutConfig["paddle"]>): Promise<Paddle> {
  paddleLoad ??= initializePaddle({
    environment: config.environment,
    token: config.clientToken,
    ...(config.customerId ? { pwCustomer: { id: config.customerId } } : {}),
  }).then(
    (paddle) => {
      if (!paddle) throw new Error("Paddle.js did not load.");
      return paddle;
    },
    () => {
      throw new Error(CHECKOUT_LOAD_FAILED);
    }
  );
  paddleLoad.catch(() => (paddleLoad = null));
  return paddleLoad;
}

/** Each plan's price as Paddle shows it in the visitor's country (local
 * currency and tax), keyed by plan. Paddle's own formatted strings, shown
 * as is - no price math or reformatting here. `taxed` is true when those
 * totals include sales tax or VAT (EU, UK and other VAT countries).
 * `recurring` is whether the plans' prices have a billing cycle, i.e. are
 * subscriptions (scripts/paddle-prices.ts) rather than one-time passes, so
 * the page never promises one while charging the other. */
async function localizedPrices(
  config: NonNullable<CheckoutConfig["paddle"]>,
): Promise<{ totals: Partial<Record<PlanKey, string>>; taxed: boolean; recurring: boolean | null }> {
  const byPrice = Object.entries(config.priceIds) as [PlanKey, string][];
  if (byPrice.length === 0) return { totals: {}, taxed: false, recurring: null };
  const paddle = await loadPaddle(config);
  const preview = await paddle.PricePreview({
    items: byPrice.map(([, priceId]) => ({ priceId, quantity: 1 })),
    ...(config.country ? { address: { countryCode: config.country } } : {}),
  });
  const totals: Partial<Record<PlanKey, string>> = {};
  let taxed = false;
  let recurring: boolean | null = null;
  for (const item of preview.data.details.lineItems) {
    const plan = byPrice.find(([, id]) => id === item.price.id)?.[0];
    if (plan) totals[plan] = item.formattedTotals.total;
    if (plan && PLANS[plan].tier) recurring = Boolean(item.price.billingCycle);
    if (Number(item.totals.tax) > 0) taxed = true;
  }
  return { totals, taxed, recurring };
}

/** While online checkout is being set up, buyers message us on WhatsApp
 * and get a payment link by hand. On when NEXT_PUBLIC_MANUAL_PAYMENTS=1,
 * or automatically when no gateway is configured. */
const MANUAL_PAYMENTS_FLAG = process.env.NEXT_PUBLIC_MANUAL_PAYMENTS === "1";
const SUPPORT_PHONE_DISPLAY = "075 445 3334";
const SUPPORT_WHATSAPP = "94754453334";

function whatsappLink(text: string) {
  return `https://wa.me/${SUPPORT_WHATSAPP}?text=${encodeURIComponent(text)}`;
}

const res = (r: string) => (r === "4k" ? "4K" : r);

/** The video cleanup length line for a card, when that tool is on. */
const cleanupLimit = (tier: Tier) =>
  AI_CLEANUP_ENABLED ? [`AI video cleanup up to ${formatCleanupLimit(MAX_CLEANUP_SECONDS[tier])} per clip`] : [];

type PricingMessages = ClientMessages["pricing"];

/** Card copy per tier. Limits come from TIER_LIMITS so the page can't
 * drift from what /api/export actually enforces. The AI cleanup lines stay
 * English while that feature is off. */
function tierCards(t: PricingMessages, gateway: CreditGateway): { tier: Tier; tagline: string; popular?: boolean; features: string[] }[] {
  return TIER_ORDER.map((tier) => {
    const copy = t.tiers[tier];
    const features = [...(tier === "free" ? [t.trial.feature] : []), ...copy.features].map((f) =>
      fmt(f, {
        days: TRIAL_DAYS,
        res: res(TIER_LIMITS[tier].maxDesktopResolution),
        daily: FREE_DAILY_CREDITS,
        credits: tier === "free" ? 0 : creditsFor(tier, gateway),
        dub: Math.round((TIER_LIMITS[tier].maxDubSeconds ?? 0) / 60),
      }),
    );
    // The cleanup lines follow the credits line, which is last except on
    // Pro, where "Usage and billing history" comes after it.
    const at = tier === "pro" ? features.length - 1 : features.length;
    const cleanupPro = tier === "pro" && AI_CLEANUP_ENABLED ? ["Image cleanup tool", "Highest-quality AI cleanup (motion-tracked)"] : [];
    features.splice(at, 0, ...cleanupLimit(tier), ...cleanupPro);
    return { tier, tagline: copy.tagline, popular: tier === "starter", features };
  });
}

const SUBSCRIPTION_KEYS: Record<Exclude<Tier, "free">, Record<Billing, PlanKey>> = {
  lite: { month: "lite", year: "lite_yearly" },
  starter: { month: "starter", year: "starter_yearly" },
  pro: { month: "pro", year: "pro_yearly" },
};

function comparison(t: PricingMessages, gateway: CreditGateway): { label: string; values: Record<Tier, string | boolean> }[] {
  const r = t.rows;
  const all = (n: number) => fmt(r.all, { n });
  const tr = t.trial.rows;
  /** Included from `from` up, as FEATURE_TIER says. */
  const from = (needed: Tier) => Object.fromEntries(TIER_ORDER.map((tier) => [tier, tierAtLeast(tier, needed)])) as Record<Tier, boolean>;
  const per = (fn: (tier: Tier) => string) => Object.fromEntries(TIER_ORDER.map((tier) => [tier, fn(tier)])) as Record<Tier, string>;
  const looks = (c: { all: number; free: number }) => per((tier) => (tier === "free" ? fmt(r.basic, { n: c.free }) : all(c.all)));
  const minutes = (seconds: number | null) => (seconds === null ? r.noLimit : fmt(r.upToMinutes, { n: Math.round(seconds / 60) }));
  return [
  { label: fmt(tr.trial, { days: TRIAL_DAYS }), values: { free: true, lite: true, starter: true, pro: true } },
  { label: tr.recorder, values: { free: true, lite: true, starter: true, pro: true } },
  { label: r.trim, values: { free: true, lite: true, starter: true, pro: true } },
  { label: r.text, values: { free: true, lite: true, starter: true, pro: true } },
  { label: r.canvas, values: { free: true, lite: true, starter: true, pro: true } },
  { label: r.transitions, values: looks(LOOK_COUNTS.transitions) },
  { label: r.filters, values: looks(LOOK_COUNTS.filters) },
  { label: r.effects, values: looks(LOOK_COUNTS.effects) },
  { label: tr.powerTools, values: from(FEATURE_TIER.karaoke) },
  { label: tr.proTools, values: from(FEATURE_TIER.chromaKey) },
  { label: tr.outputs, values: from(FEATURE_TIER.gif) },
  { label: tr.customFonts, values: from(FEATURE_TIER.customFont) },
  { label: tr.translate, values: per((tier) => minutes(TIER_LIMITS[tier].maxDubSeconds)) },
  {
    label: tr.cleanup,
    values: per((tier) => {
      const n = TIER_LIMITS[tier].cleanupRuns;
      return n === null ? tr.unlimited : fmt(tr.perVideo, { n });
    }),
  },
  { label: tr.draft, values: per((tier) => minutes(TIER_LIMITS[tier].maxDraftSeconds)) },
  { label: r.resolution, values: per((tier) => res(TIER_LIMITS[tier].maxDesktopResolution)) },
  { label: r.webResolution, values: per((tier) => res(TIER_LIMITS[tier].maxResolution)) },
  {
    label: r.exports,
    values: {
      free: String(TIER_LIMITS.free.dailyExports),
      lite: String(TIER_LIMITS.lite.dailyExports),
      starter: String(TIER_LIMITS.starter.dailyExports),
      pro: String(TIER_LIMITS.pro.dailyExports),
    },
  },
  {
    label: r.exportLength,
    values: Object.fromEntries(
      TIER_ORDER.map((tier) => {
        const max = TIER_LIMITS[tier].maxExportSeconds;
        return [tier, max === null ? r.noLimit : fmt(r.upToMinutes, { n: Math.round(max / 60) })];
      }),
    ) as Record<Tier, string>,
  },
  {
    label: r.credits,
    values: {
      free: fmt(r.perDay, { n: FREE_DAILY_CREDITS }),
      lite: fmt(r.perDayPlus, { daily: FREE_DAILY_CREDITS, n: creditsFor("lite", gateway) }),
      starter: fmt(r.perDayPlus, { daily: FREE_DAILY_CREDITS, n: creditsFor("starter", gateway) }),
      pro: fmt(r.perDayPlus, { daily: FREE_DAILY_CREDITS, n: creditsFor("pro", gateway) }),
    },
  },
  ...(AI_CLEANUP_ENABLED
    ? [
        {
          label: "AI video cleanup length per clip",
          values: {
            free: formatCleanupLimit(MAX_CLEANUP_SECONDS.free),
            lite: formatCleanupLimit(MAX_CLEANUP_SECONDS.lite),
            starter: formatCleanupLimit(MAX_CLEANUP_SECONDS.starter),
            pro: formatCleanupLimit(MAX_CLEANUP_SECONDS.pro),
          },
        },
      ]
    : []),
  ];
}

/** `children`: server-rendered content after the plans (the pricing FAQ),
 * kept out of this client bundle and in the page's HTML for crawlers. */
export default function PricingClient({ children }: { children?: React.ReactNode }) {
  const { lang, t: messages } = useI18n();
  const t = messages.pricing;
  const href = useLocaleHref();
  const [billing, setBilling] = useState<Billing>("month");
  const [loading, setLoading] = useState<PlanKey | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [isSignedIn, setIsSignedIn] = useState(false);
  const [currentTier, setCurrentTier] = useState<Tier | null>(null);
  const [trialEndsAt, setTrialEndsAt] = useState<string | null>(null);
  const [checkoutConfig, setCheckoutConfig] = useState<CheckoutConfig | null>(null);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [localPrices, setLocalPrices] = useState<Partial<Record<PlanKey, string>>>({});
  const [pricesTaxed, setPricesTaxed] = useState(false);
  const [pricesRecurring, setPricesRecurring] = useState<boolean | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [promoCode, setPromoCode] = useState<string | null>(null);
  const [promoInput, setPromoInput] = useState("");
  const [promoError, setPromoError] = useState<string | null>(null);
  const [promoChecking, setPromoChecking] = useState(false);
  const promo = promoCode ? checkoutConfig?.promo ?? null : null;
  // Payments.lk (and its manual WhatsApp stand-in) charges rupees, so those
  // visitors see rupee prices; set once the checkout config has answered.
  const showLkr = checkoutConfig ? checkoutConfig.gateway !== "paddle" : false;
  const manualPayments = MANUAL_PAYMENTS_FLAG || checkoutConfig?.gateway === null;
  // Paddle sells subscriptions, Payments.lk passes. The price preview has
  // the last word: one-time Paddle prices still read as passes.
  const subscriptions = checkoutConfig?.gateway === "paddle" && pricesRecurring !== false;
  const subscription = checkoutConfig?.subscription ?? null;
  const formatDay = (iso: string | null | undefined) =>
    iso ? new Date(iso).toLocaleDateString(lang, { month: "long", day: "numeric", year: "numeric" }) : "";
  const planName = (key: PlanKey) => `${PLANS[key].label} (${PLANS[key].period === "year" ? t.yearly : t.monthly})`;

  useEffect(() => {
    if (checkoutUrl) window.location.href = checkoutUrl;
  }, [checkoutUrl]);

  // Also drives the `logged_in` property on pricing_viewed/checkout_started
  // below - a local session read, same pattern as the tool demo components.
  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data }) => {
      const signedIn = Boolean(data.user);
      setIsSignedIn(signedIn);
      setUserEmail(data.user?.email ?? null);
      trackEvent("pricing_viewed", { logged_in: signedIn, source: landingPagePath() });
      // After the session read, so Paddle Retain gets the signed-in
      // customer. Paddle.js loads up front so the overlay opens instantly.
      const code = readPromoCode();
      fetch(code ? `/api/checkout?promo=${encodeURIComponent(code)}` : "/api/checkout")
        .then((r) => (r.ok ? r.json() : null))
        .then((c: CheckoutConfig | null) => {
          if (!c) return;
          setCheckoutConfig(c);
          setPromoCode(c.promo ? code : null);
          setPromoError(c.promoError);
          if (!c.promo) rememberPromoCode(null);
          // Until the preview answers (or if it fails), cards show the USD list price.
          if (c.paddle)
            localizedPrices(c.paddle)
              .then(({ totals, taxed, recurring }) => {
                setLocalPrices(totals);
                setPricesTaxed(taxed);
                setPricesRecurring(recurring);
              })
              .catch(() => {});
        })
        .catch(() => {});
      if (signedIn) {
        fetch("/api/credits")
          .then((r) => (r.ok ? r.json() : null))
          .then((d) => {
            if (!d) return;
            setCurrentTier(toTier(d.plan));
            setTrialEndsAt(d.trialEndsAt ?? null);
          })
          .catch(() => {});
      }
    });
  }, []);

  // A canceled Payments.lk checkout bounces back here with ?canceled=1
  // (successful ones land on /welcome). Stripped so a bookmark stays clean.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("canceled") === "1") {
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, []);

  // Re-reads the checkout config with the code, which answers with the
  // offer if the code is live and unused by this account, or why not.
  const applyPromo = async (code: string) => {
    const trimmed = code.trim().slice(0, 40);
    if (!trimmed) return;
    setPromoChecking(true);
    setPromoError(null);
    try {
      const res = await fetch(`/api/checkout?promo=${encodeURIComponent(trimmed)}`);
      const c: CheckoutConfig | null = res.ok ? await res.json() : null;
      if (!c) throw new Error();
      setCheckoutConfig(c);
      setPromoCode(c.promo ? trimmed : null);
      setPromoError(c.promoError);
      rememberPromoCode(c.promo ? trimmed : null);
      if (c.promo) setPromoInput("");
    } catch {
      setPromoError(t.promoCheckFailed);
    } finally {
      setPromoChecking(false);
    }
  };

  const removePromo = () => {
    setPromoCode(null);
    setPromoError(null);
    rememberPromoCode(null);
  };

  const buy = async (plan: PlanKey) => {
    trackEvent("checkout_started", { plan, logged_in: isSignedIn, ...(manualPayments ? { gateway: "manual" } : {}) });
    if (manualPayments) {
      const p = PLANS[plan];
      const text =
        (p.period
          ? `Hi WipeClip, I'd like to buy the ${p.label} plan (${p.priceLabel} for ${p.period === "year" ? "1 year" : "30 days"}).`
          : `Hi WipeClip, I'd like to buy the ${p.label} (${p.priceLabel}, ${p.credits} AI credits).`) +
        (userEmail ? ` My account email: ${userEmail}` : "");
      window.open(whatsappLink(text), "_blank", "noopener,noreferrer");
      return;
    }
    setLoading(plan);
    setError(null);
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan, ...(promoCode ? { promo: promoCode } : {}) }),
      });
      // Parsed from text so an HTML error page (proxy or platform error, not
      // this app's JSON) surfaces as a status code instead of a JSON parse error.
      const text = await res.text();
      let data: {
        url?: string;
        paddle?: { transactionId: string; email: string | null; successUrl: string };
        error?: string;
        promoBlocked?: boolean;
      } | null = null;
      try {
        data = JSON.parse(text);
      } catch {}
      if (data?.promoBlocked) {
        // Already used on this account: drop the code and say why; buying again charges the list price.
        removePromo();
        setPromoError(data.error ?? t.promoBlocked);
        setLoading(null);
        return;
      }
      if (res.ok && data?.paddle && checkoutConfig?.paddle) {
        const paddle = await loadPaddle(checkoutConfig.paddle);
        paddle.Checkout.open({
          transactionId: data.paddle.transactionId,
          ...(data.paddle.email ? { customer: { email: data.paddle.email } } : {}),
          // No discount box in Paddle's checkout: codes are entered on this
          // page, where the server allows each account one use.
          settings: {
            displayMode: "overlay",
            variant: "one-page",
            successUrl: data.paddle.successUrl,
            showAddDiscounts: false,
          },
        });
        setLoading(null);
        return;
      }
      if (!res.ok || !data?.url) throw new Error(data?.error ?? `Could not start checkout (HTTP ${res.status}).`);
      setCheckoutUrl(data.url);
    } catch (e) {
      setError(e instanceof Error ? (e.message === CHECKOUT_LOAD_FAILED ? t.checkoutLoadFailed : e.message) : t.checkoutFailed);
      setLoading(null);
    }
  };

  /** Moves the live subscription to another plan (/api/subscription), after
   * the customer confirms what it costs and when it starts. */
  const changePlan = async (key: PlanKey) => {
    if (!subscription) return;
    const kind = planChange(subscription, key);
    if (kind === "same" || kind === "blocked") return;
    const date = formatDay(subscription.cancelAt ?? subscription.renewsAt);
    const question =
      kind === "now"
        ? fmt(t.confirmNow, { plan: planName(key) })
        : kind === "revert"
          ? fmt(t.confirmRevert, { plan: planName(key), date })
          : fmt(t.confirmRenewal, { plan: planName(key), current: planName(subscription.paidPlan), date });
    if (!(await confirmAction(question))) return;
    trackEvent("subscription_change", { from: subscription.plan, to: key, kind });
    setLoading(key);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "change", plan: key }),
      });
      const data: { subscription?: SubscriptionInfo | null; error?: string } | null = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? t.changeFailed);
      setCheckoutConfig((c) => (c ? { ...c, subscription: data?.subscription ?? c.subscription } : c));
      setNotice(
        kind === "now"
          ? fmt(t.switchedNow, { plan: planName(key) })
          : kind === "revert"
            ? fmt(t.reverted, { plan: planName(key) })
            : fmt(t.switchedLater, { plan: planName(key), date }),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : t.changeFailed);
    } finally {
      setLoading(null);
    }
  };

  // Rupee buyers get the Payments.lk credit amounts (creditsFor).
  const creditGateway: CreditGateway = showLkr ? "payments_lk" : "paddle";
  const tiers = tierCards(t, creditGateway);
  const rows = comparison(t, creditGateway);
  const planLabel = (key: PlanKey) => (key === "payg" ? t.paygLabel : PLANS[key].label);

  return (
      <main className="flex-1 px-6 pt-36 pb-28 relative overflow-hidden">
        {/* Background glow meshes */}
        <div
          aria-hidden
          className="animate-blob absolute top-20 left-1/4 h-[500px] w-[500px] rounded-full bg-accent/5 blur-[140px] pointer-events-none -z-10 dark:bg-accent/15"
        />
        <div
          aria-hidden
          className="animate-blob absolute top-40 right-1/4 h-[500px] w-[500px] rounded-full bg-accent-2/5 blur-[140px] [animation-delay:4s] pointer-events-none -z-10 dark:bg-accent-2/15"
        />

        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-4 inline-flex items-center gap-1.5 rounded-full bg-surface-2/90 border border-border px-3.5 py-1 text-xs font-semibold text-muted">
            {t.badge}
          </div>
          <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl text-foreground">
            {t.title}<span className="text-gradient">{t.titleHighlight}</span>
          </h1>
          <p className="mt-4 text-base sm:text-lg text-muted max-w-xl mx-auto">
            {subscriptions
              ? fmt(t.introSub, { price: localPrices.lite ?? PLANS.lite.priceLabel })
              : fmt(t.intro, { price: showLkr ? formatLkr(PLANS.lite.amountCents) : PLANS.lite.priceLabel })}
          </p>
          <div
            role="status"
            className="mx-auto mt-6 max-w-xl rounded-2xl border border-emerald-500/50 bg-emerald-500/10 px-5 py-3 text-sm text-foreground"
          >
            <p className="font-semibold">
              {trialEndsAt
                ? fmt(t.trial.active, {
                    date: new Date(trialEndsAt).toLocaleDateString(lang, { month: "long", day: "numeric", year: "numeric" }),
                  })
                : fmt(t.trial.banner, { days: TRIAL_DAYS })}
            </p>
          </div>

          <div className="mt-8 inline-flex rounded-full border border-border bg-surface-2/80 p-1 text-sm font-semibold" role="radiogroup" aria-label={t.billingPeriod}>
            {(["month", "year"] as const).map((b) => (
              <button
                key={b}
                type="button"
                role="radio"
                aria-checked={billing === b}
                onClick={() => setBilling(b)}
                className={`rounded-full px-5 py-2 transition ${billing === b ? "bg-foreground text-background" : "text-muted hover:text-foreground"}`}
              >
                {b === "month" ? (subscriptions ? t.monthly : t.days30) : subscriptions ? t.yearly : t.year1}
                {b === "year" && (
                  <span className="ml-1.5 text-[11px] font-bold text-emerald-500">{fmt(t.save, { percent: YEARLY_SAVING_PERCENT })}</span>
                )}
              </button>
            ))}
          </div>
        </div>

        {!manualPayments && checkoutConfig && (
          promo ? (
            <div
              role="status"
              className="mx-auto mt-10 max-w-2xl rounded-2xl border border-emerald-500/50 bg-emerald-500/10 px-5 py-4 text-center text-sm text-foreground"
            >
              <p className="font-semibold">
                {fmt(t.promoApplied, {
                  code: promoCode ?? "",
                  percent: promo.percent,
                  plans: promo.plans.map(planLabel).filter((l, i, a) => a.indexOf(l) === i).join(t.and),
                })}
              </p>
              <p className="mt-1 text-muted">
                {fmt(t.promoUntil, {
                  date: new Date(promo.endsAt).toLocaleDateString(lang, { month: "long", day: "numeric", year: "numeric" }),
                })}{" "}
                <button type="button" onClick={removePromo} className="underline hover:text-foreground">
                  {t.removeCode}
                </button>
              </p>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                applyPromo(promoInput);
              }}
              className="mx-auto mt-8 flex max-w-sm flex-col items-center gap-2"
            >
              <div className="flex w-full gap-2">
                <input
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value)}
                  placeholder={t.haveCode}
                  aria-label={t.discountCode}
                  autoComplete="off"
                  className="flex-1 rounded-full border border-border bg-surface-2/80 px-4 py-2 text-sm uppercase text-foreground placeholder:normal-case"
                />
                <button
                  type="submit"
                  disabled={promoChecking || !promoInput.trim()}
                  className="btn-secondary rounded-full px-5 py-2 text-xs font-bold disabled:opacity-50"
                >
                  {promoChecking ? t.checking : t.apply}
                </button>
              </div>
              {promoError && <p role="alert" className="text-xs text-red-500">{promoError}</p>}
            </form>
          )
        )}

        {manualPayments && (
          <div
            role="status"
            className="mx-auto mt-10 max-w-2xl rounded-2xl border border-amber-400/60 bg-amber-400/10 px-5 py-4 text-center text-sm text-foreground"
          >
            <p className="font-semibold">{t.manualTitle}</p>
            <p className="mt-1 text-muted">
              {rich(t.manualBody, {
                phone: (
                  <a
                    href={whatsappLink("Hi WipeClip, I'd like a payment link for a plan.")}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-foreground underline"
                  >
                    {SUPPORT_PHONE_DISPLAY}
                  </a>
                ),
              })}
            </p>
          </div>
        )}

        <div className="mx-auto mt-14 grid max-w-7xl gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {tiers.map((card) => {
            const key = card.tier === "free" ? null : SUBSCRIPTION_KEYS[card.tier][billing];
            const plan = key ? PLANS[key] : null;
            const isCurrent = currentTier === card.tier;
            return (
              <div
                key={card.tier}
                className={`glass-card rounded-[2rem] p-7 flex flex-col justify-between relative transition-all border ${
                  card.popular
                    ? "border-cyan-400 shadow-[0_0_35px_rgba(34,211,238,0.25)] bg-surface-2/90"
                    : "border-border/80 hover:border-cyan-500/40"
                }`}
              >
                {card.popular && (
                  <div className="absolute -top-3.5 left-1/2 -translate-x-1/2 rounded-full bg-gradient-to-r from-accent to-accent-2 px-3.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white shadow-lg">
                    {t.mostPopular}
                  </div>
                )}

                <div>
                  <div className="flex items-center justify-between">
                    <h2 className="inline-block rounded-full bg-surface-3 border border-border px-3 py-1 text-xs font-semibold text-foreground">
                      {plan ? plan.label : t.free}
                    </h2>
                    {isCurrent && <span className="text-[11px] font-bold text-emerald-500">{t.currentPlan}</span>}
                  </div>

                  <div className="mt-4">
                    <span className="font-mono text-3xl font-extrabold text-foreground">
                      {key && plan
                        ? showLkr
                          ? formatLkr(plan.amountCents)
                          : (localPrices[key] ?? plan.priceLabel)
                        : showLkr
                          ? formatLkr(0)
                          : "$0"}
                    </span>
                    <span className="text-xs text-muted">
                      {" "}
                      {plan
                        ? plan.period === "year"
                          ? subscriptions
                            ? t.perYear
                            : t.forYear
                          : subscriptions
                            ? t.perMonth
                            : t.for30
                        : t.forever}
                    </span>
                    {key && promo?.plans.includes(key) && (
                      <p className="mt-1 text-[11px] font-bold text-emerald-500">{fmt(t.offAtCheckout, { percent: promo.percent })}</p>
                    )}
                    {plan && (
                      <p className="mt-1 text-[11px] text-muted">
                        {pricesTaxed ? t.inclTax : ""}
                        {subscriptions
                          ? fmt(plan.period === "year" ? t.autoRenewYear : t.autoRenewMonth, { n: creditsFor(key!, creditGateway) })
                          : fmt(t.oneTime, { n: creditsFor(key!, creditGateway) })}
                      </p>
                    )}
                  </div>

                  <p className="mt-3 text-xs text-muted leading-relaxed">{card.tagline}</p>

                  <div className="mt-6 border-t border-border/60 pt-6">
                    <ul className="space-y-3 text-xs text-muted">
                      {card.features.map((f) => (
                        <li key={f} className="flex items-start gap-2">
                          <span className="text-cyan-600 font-bold">✓</span>
                          <span className="text-foreground/90">{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="mt-8">
                  {key && plan && subscription && !manualPayments ? (
                    (() => {
                      // Subscribed: this card is the current plan or a change of plan.
                      const kind = planChange(subscription, key);
                      if (kind === "same") {
                        return (
                          <Link href={href("/profile")} className="btn-secondary block w-full rounded-full py-3 text-center text-xs font-bold">
                            {t.manage}
                          </Link>
                        );
                      }
                      return (
                        <>
                          <button
                            onClick={() => changePlan(key)}
                            disabled={loading !== null || kind === "blocked"}
                            className={`w-full rounded-full py-3 text-xs font-bold transition-all ${card.popular ? "btn-primary" : "btn-secondary"} disabled:opacity-50`}
                          >
                            {loading === key ? t.switching : fmt(kind === "revert" ? t.keepPlan : t.switchTo, { plan: plan.label })}
                          </button>
                          {kind === "blocked" && <p className="mt-2 text-center text-[11px] text-muted">{t.yearlyBlocked}</p>}
                        </>
                      );
                    })()
                  ) : key && plan ? (
                    <button
                      onClick={() => buy(key)}
                      disabled={loading !== null}
                      className={`w-full rounded-full py-3 text-xs font-bold transition-all ${card.popular ? "btn-primary" : "btn-secondary"} disabled:opacity-50`}
                    >
                      {loading === key
                        ? t.openingCheckout
                        : manualPayments
                          ? fmt(t.getViaWhatsapp, { plan: plan.label })
                          : isCurrent
                            ? fmt(t.renew, { plan: plan.label })
                            : fmt(t.get, { plan: plan.label })}
                    </button>
                  ) : (
                    <Link href={href("/download")} className="btn-secondary block w-full rounded-full py-3 text-center text-xs font-semibold">
                      {t.downloadFree}
                    </Link>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="glass-card mx-auto mt-6 flex max-w-7xl flex-col items-center justify-between gap-4 rounded-[2rem] border border-border/80 p-6 sm:flex-row">
          <div className="text-center sm:text-left">
            <h2 className="text-sm font-bold text-foreground">{t.onlyAi}</h2>
            <p className="mt-1 text-xs text-muted">
              {rich(t.paygLine, {
                label: t.paygLabel,
                n: PLANS.payg.credits,
                price: (
                  <span className="font-mono font-bold text-foreground">
                    {showLkr ? formatLkr(PLANS.payg.amountCents) : (localPrices.payg ?? PLANS.payg.priceLabel)}
                  </span>
                ),
              })}
              {t.paygNote}
            </p>
          </div>
          <button
            onClick={() => buy("payg")}
            disabled={loading !== null}
            className="btn-secondary shrink-0 rounded-full px-6 py-3 text-xs font-bold disabled:opacity-50"
          >
            {loading === "payg" ? t.openingCheckout : manualPayments ? t.creditsViaWhatsapp : t.buyCredits}
          </button>
        </div>

        <p className="mx-auto mt-6 max-w-2xl text-center text-xs text-muted">
          {AI_CLEANUP_ENABLED ? (
            <>
              {subscriptions
                ? "Plans renew automatically until you cancel, which you can do from your profile at any time; you keep the plan until the end of the period you paid for. "
                : "Plans are prepaid for the period shown and don't renew automatically. Renewing early adds the time to your current plan. "}
              AI credits are used by the AI tools (object cleanup, background removal, sharpening);
              editing and exporting never use credits. Video cleanup costs 1 credit per started minute at 720p, 2 at
              1080p and 4 at 4K; images cost 1 credit each. Full refund within 14 days, see our{" "}
              <Link href="/refund-policy" className="underline hover:text-foreground">
                refund policy
              </Link>
              .
            </>
          ) : (
            rich(subscriptions ? t.footnoteSub : t.footnote, {
              link: (
                <Link href={href("/refund-policy")} className="underline hover:text-foreground">
                  {t.refundPolicy}
                </Link>
              ),
            })
          )}
        </p>

        {error && <p className="mt-6 text-center text-sm font-medium text-rose-600">{error}</p>}
        {notice && (
          <p role="status" className="mt-6 text-center text-sm font-medium text-emerald-600">
            {notice}
          </p>
        )}

        <section className="mx-auto mt-20 max-w-4xl" aria-labelledby="compare-heading">
          <h2 id="compare-heading" className="text-center font-display text-2xl font-extrabold tracking-tight text-foreground">
            {t.compare}
          </h2>
          <div className="mt-8 overflow-x-auto rounded-2xl border border-border">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead className="bg-surface-2/60 text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">{t.feature}</th>
                  <th className="px-4 py-3 font-semibold">{t.free}</th>
                  <th className="px-4 py-3 font-semibold">Lite</th>
                  <th className="px-4 py-3 font-semibold">Starter</th>
                  <th className="px-4 py-3 font-semibold">Pro</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <tr key={row.label} className={i % 2 ? "bg-surface-2/30" : ""}>
                    <td className="px-4 py-2.5 text-foreground/90">{row.label}</td>
                    {TIER_ORDER.map((tier) => {
                      const v = row.values[tier];
                      return (
                        <td key={tier} className="px-4 py-2.5 text-muted">
                          {v === true ? (
                            <span className="font-bold text-cyan-600" aria-label={t.included}>✓</span>
                          ) : v === false ? (
                            <span aria-label={t.notIncluded}>-</span>
                          ) : (
                            v
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        {children}
      </main>
  );
}
