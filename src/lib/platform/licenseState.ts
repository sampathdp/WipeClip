import { TIER_LABELS, toTier, type Tier } from "../entitlements.ts";

/** What the desktop engine says a cached licence grants right now (the
 * engine does the verification: backend/app/licensing.py). Pure helpers
 * only, so they are tested without the app (tests/desktop/licenseClient.test.ts). */
export type LicenseStatusName = "none" | "active" | "grace" | "expired" | "revoked" | "invalid";

export interface LicenseStatus {
  /** False in a development build with no public key: nothing is enforced. */
  enforced: boolean;
  status: LicenseStatusName;
  tier: Tier;
  reason: string;
  licenseId: string | null;
  validUntil: number | null;
  graceEnds: number | null;
}

const STATUSES: readonly string[] = ["none", "active", "grace", "expired", "revoked", "invalid"];

/** The engine's answer, checked: anything unexpected reads as "no licence". */
export function parseStatus(raw: unknown): LicenseStatus {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const status = typeof r.status === "string" && STATUSES.includes(r.status) ? (r.status as LicenseStatusName) : "none";
  return {
    enforced: r.enforced === true,
    status,
    // Only an active or grace licence carries its tier; everything else is Free.
    tier: status === "active" || status === "grace" ? toTier(r.tier as string) : "free",
    reason: typeof r.reason === "string" ? r.reason : "",
    licenseId: typeof r.licenseId === "string" ? r.licenseId : null,
    validUntil: num(r.validUntil),
    graceEnds: num(r.graceEnds),
  };
}

/** The message to show about a licence, or null when there is nothing to say. */
export function licenseNotice(s: LicenseStatus, hadLicense: boolean, locale = "en-GB"): string | null {
  if (!s.enforced) return null;
  const date = (ms: number | null) => (ms ? new Date(ms).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" }) : "soon");
  switch (s.status) {
    case "grace":
      return `You're using a saved ${TIER_LABELS[s.tier]} licence while offline. Connect to the internet by ${date(s.graceEnds)} to keep your plan.`;
    case "expired":
      return hadLicense ? "Your saved licence has expired, so WipeClip is on the Free plan. Connect to the internet and sign in to renew it." : null;
    case "revoked":
      return "This licence was cancelled (for example after a refund), so WipeClip is on the Free plan.";
    case "invalid":
      return hadLicense ? "This device's licence could not be verified, so WipeClip is on the Free plan. Sign in again to restore it." : null;
    default:
      return null;
  }
}

/** A failed fetch (no connection, DNS, the site down): the one kind of
 * error where a saved licence may stand in for the site's ticket. An HTTP
 * answer (even a refusal) is never one - the site said no. */
export function isOfflineError(e: unknown): boolean {
  return e instanceof TypeError;
}

/** A licence token's account id, read without verifying it (the engine
 * verifies the signature): only to avoid using another account's licence. */
export function licenseAccount(token: string | null): string | null {
  if (!token?.startsWith("WCL1.")) return null;
  try {
    const body = token.slice(5).split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    const sub = (JSON.parse(atob(body + "=".repeat((4 - (body.length % 4)) % 4))) as { sub?: unknown }).sub;
    return typeof sub === "string" ? sub : null;
  } catch {
    return null;
  }
}

/** Whether a saved licence is worth asking the engine about, judged from its
 * own (unverified) contents: past its refresh deadline or paid period, or
 * named on the saved revocation list. A licence that looks fine is left
 * alone, so the banner never starts the engine (it starts on first use, see
 * engine.rs) just to say nothing. The engine's verdict is the real one. */
export function licenseLooksLapsed(token: string | null, revocations: string | null, now = Date.now()): boolean {
  if (!token?.startsWith("WCL1.")) return false;
  const read = (text: string) => JSON.parse(atob(pad(text.split(".")[0].replace(/-/g, "+").replace(/_/g, "/")))) as Record<string, unknown>;
  const pad = (b: string) => b + "=".repeat((4 - (b.length % 4)) % 4);
  try {
    const p = read(token.slice(5));
    if (typeof p.exp !== "number" || now > p.exp) return true;
    if (typeof p.until === "number" && now > p.until) return true;
    if (revocations?.startsWith("WCR1.") && typeof p.lid === "string") {
      const lids = read(revocations.slice(5)).lids;
      if (Array.isArray(lids) && lids.includes(p.lid)) return true;
    }
    return false;
  } catch {
    return true; // unreadable: let the engine say
  }
}
