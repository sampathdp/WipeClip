"use client";

import { useState } from "react";
import Link from "next/link";
import { PLANS } from "@/lib/credits";
import { confirmAction } from "@/lib/platform";
import type { SubscriptionInfo } from "@/lib/subscriptionPlans";
import { useI18n, useLocaleHref } from "@/i18n/client";
import { fmt } from "@/i18n/format";

type Action = "portal" | "cancel" | "resume";

/** The profile page's plan card for an account with a Paddle subscription:
 * when it renews or ends, and the controls to manage it. Cancelling is one
 * click plus a confirmation, here on the site, as consumer law in France
 * and the rest of the EU asks; billing details and invoices open Paddle's
 * customer portal. */
export default function SubscriptionPanel({ initial }: { initial: SubscriptionInfo }) {
  const { lang, t: messages } = useI18n();
  const t = messages.subscription;
  const href = useLocaleHref();
  const [info, setInfo] = useState(initial);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);

  const day = (iso: string | null) =>
    iso ? new Date(iso).toLocaleDateString(lang === "en" ? "en-US" : lang, { year: "numeric", month: "short", day: "numeric" }) : "";
  const plan = PLANS[info.plan];
  const endDate = day(info.cancelAt ?? info.renewsAt);

  const run = async (action: Action) => {
    if (action === "cancel" && !(await confirmAction(fmt(t.confirmCancel, { date: endDate })))) return;
    setBusy(action);
    setError(null);
    try {
      const res = await fetch("/api/subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data: { url?: string; subscription?: SubscriptionInfo | null; error?: string } | null = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error ?? t.failed);
      if (action === "portal" && data?.url) {
        window.location.assign(data.url);
        return;
      }
      if (data?.subscription) setInfo(data.subscription);
    } catch (e) {
      setError(e instanceof Error ? e.message : t.failed);
    } finally {
      setBusy(null);
    }
  };

  let status: string;
  if (info.status === "past_due") status = t.paymentFailed;
  else if (info.cancelAt) status = fmt(t.endsOn, { date: endDate });
  else if (info.plan !== info.paidPlan) status = fmt(t.switchesTo, { plan: plan.label, date: endDate });
  else status = fmt(t.renewsOn, { date: endDate });

  const button = "btn-secondary rounded-full px-4 py-2 text-center text-sm font-semibold disabled:opacity-50";
  return (
    <div className="mt-1 flex flex-1 flex-col">
      <p className={`text-xs ${info.status === "past_due" ? "font-semibold text-rose-600" : "text-muted"}`}>{status}</p>
      <div className="mt-auto flex flex-col gap-2 pt-4">
        {info.cancelAt ? (
          <button type="button" onClick={() => run("resume")} disabled={busy !== null} className={button}>
            {busy === "resume" ? t.working : t.resume}
          </button>
        ) : (
          <Link href={href("/pricing")} className={button}>
            {t.changePlan}
          </Link>
        )}
        <button type="button" onClick={() => run("portal")} disabled={busy !== null} className={button}>
          {busy === "portal" ? t.working : t.billing}
        </button>
        {!info.cancelAt && (
          <button
            type="button"
            onClick={() => run("cancel")}
            disabled={busy !== null}
            className="rounded-full px-4 py-2 text-center text-xs font-semibold text-muted underline hover:text-foreground disabled:opacity-50"
          >
            {busy === "cancel" ? t.working : t.cancel}
          </button>
        )}
        {error && (
          <p role="alert" className="text-xs text-rose-600">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
