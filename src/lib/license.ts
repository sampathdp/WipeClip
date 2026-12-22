import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from "node:crypto";

/** Signed licences for the desktop app: the website half.
 *
 * The site signs with an Ed25519 *private* key (LICENSE_SIGNING_KEY, a server
 * secret that is never shipped). The desktop app and its engine carry only
 * the public key (src-tauri/license-public-key.txt) and verify with it
 * (backend/app/licensing.py explains the trust rules). Nothing a user holds
 * can mint a token.
 *
 *   licence      "WCL1." + b64url(payload JSON) + "." + b64url(signature)
 *   revocations  "WCR1." + same shape
 *   ticket       the existing "payload.hmac" job ticket (src/lib/jobTicket.ts)
 *                gets a third part, an Ed25519 signature, when it is for the
 *                desktop engine (`local`).
 *
 * The signature covers a per-type domain prefix plus the payload text exactly
 * as sent, so a ticket cannot be replayed as a licence or the reverse, and
 * nothing is re-serialised before checking.
 *
 * Entitlements are not stored in a licence: it names a paid tier and the
 * tier table (src/lib/entitlements.ts) decides what that includes, so prices
 * and plan contents stay where they are.
 */

export const LICENSE_PREFIX = "WCL1.";
export const REVOCATIONS_PREFIX = "WCR1.";
export const LICENSE_DOMAIN = "wipeclip-license-v1\n";
export const REVOCATIONS_DOMAIN = "wipeclip-revocations-v1\n";
export const TICKET_DOMAIN = "wipeclip-ticket-v1\n";

/** Tiers that carry a licence: Free needs none. */
export const LICENSED_TIERS = ["lite", "starter", "pro"] as const;
export type LicensedTier = (typeof LICENSED_TIERS)[number];

const DAY_MS = 86_400_000;

export interface LicensePayload {
  v: 1;
  typ: "license";
  /** Licence id: what a revocation names. One per issued token. */
  lid: string;
  /** Account (Supabase user id). */
  sub: string;
  /** The install this licence is for (random id the app keeps in the OS store). */
  dev: string;
  plan: LicensedTier;
  /** Issued at and expires at (ms): when the app must have refreshed by. */
  iat: number;
  exp: number;
  /** End of the paid period (ms), or null for no end. Past it the plan is
   * over, whatever the grace period says. */
  until: number | null;
  /** Seconds the plan still applies after `exp` while the app is offline. */
  grace: number;
  kid: string;
}

export interface LicenseSettings {
  /** How long one licence is trusted before the app must refresh it. */
  ttlDays: number;
  /** Offline grace after that, in days. */
  graceDays: number;
  /** Installs one account may activate at once. */
  maxDevices: number;
}

function positive(raw: string | undefined, fallback: number, max: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : fallback;
}

/** Tunable without a release: LICENSE_TTL_DAYS, LICENSE_GRACE_DAYS, LICENSE_MAX_DEVICES. */
export function licenseSettings(env: Record<string, string | undefined> = process.env): LicenseSettings {
  return {
    ttlDays: positive(env.LICENSE_TTL_DAYS, 7, 90),
    graceDays: positive(env.LICENSE_GRACE_DAYS, 7, 30),
    maxDevices: Math.floor(positive(env.LICENSE_MAX_DEVICES, 5, 50)),
  };
}

// --- keys ----------------------------------------------------------------------

/** The private key from LICENSE_SIGNING_KEY: PKCS#8 PEM (newlines may be
 * written as \n) or the base64 of its DER. Null when not configured. */
export function signingKey(raw: string | undefined = process.env.LICENSE_SIGNING_KEY): KeyObject | null {
  const text = raw?.trim().replace(/\\n/g, "\n");
  if (!text) return null;
  const key = text.includes("BEGIN")
    ? createPrivateKey(text)
    : createPrivateKey({ key: Buffer.from(text, "base64"), format: "der", type: "pkcs8" });
  if (key.asymmetricKeyType !== "ed25519") throw new Error("LICENSE_SIGNING_KEY must be an Ed25519 key.");
  return key;
}

/** The 32-byte public key as base64url: what the desktop app embeds. */
export function publicKeyText(key: KeyObject): string {
  return createPublicKey(key).export({ format: "jwk" }).x as string;
}

function publicKeyObject(publicKey: string): KeyObject {
  return createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: publicKey }, format: "jwk" });
}

// --- signing -------------------------------------------------------------------

const b64 = (data: string | Buffer) => Buffer.from(data).toString("base64url");

function signText(domain: string, payloadB64: string, key: KeyObject): string {
  return sign(null, Buffer.from(domain + payloadB64), key).toString("base64url");
}

function signToken(prefix: string, domain: string, payload: object, key: KeyObject): string {
  const body = b64(JSON.stringify(payload));
  return `${prefix}${body}.${signText(domain, body, key)}`;
}

/** The payload of a correctly signed token of this type, or null. This is
 * what the desktop engine's verifier does, written once more for tests and
 * server-side checks. */
function verifyToken(token: string, prefix: string, domain: string, publicKey: string): Record<string, unknown> | null {
  if (!token.startsWith(prefix)) return null;
  const parts = token.slice(prefix.length).split(".");
  if (parts.length !== 2) return null;
  try {
    const ok = verify(null, Buffer.from(domain + parts[0]), publicKeyObject(publicKey), Buffer.from(parts[1], "base64url"));
    if (!ok) return null;
    const payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    return payload && typeof payload === "object" && !Array.isArray(payload) ? payload : null;
  } catch {
    return null;
  }
}

export interface IssueInput {
  id: string;
  userId: string;
  deviceId: string;
  plan: LicensedTier;
  /** End of the paid period (the account's plan_expires_at), or null. */
  until: Date | null;
  now?: number;
  settings?: LicenseSettings;
  kid?: string;
}

/** A new licence for one device. The expiry is the refresh deadline; the
 * paid period's end is carried separately and is never extended by it. */
export function issueLicense(input: IssueInput, key: KeyObject): { token: string; payload: LicensePayload } {
  const now = input.now ?? Date.now();
  const s = input.settings ?? licenseSettings();
  const payload: LicensePayload = {
    v: 1,
    typ: "license",
    lid: input.id,
    sub: input.userId,
    dev: input.deviceId,
    plan: input.plan,
    iat: now,
    exp: now + s.ttlDays * DAY_MS,
    until: input.until ? input.until.getTime() : null,
    grace: Math.round(s.graceDays * 86_400),
    kid: input.kid ?? "1",
  };
  return { token: signToken(LICENSE_PREFIX, LICENSE_DOMAIN, payload, key), payload };
}

export function verifyLicense(token: string, publicKey: string): LicensePayload | null {
  const p = verifyToken(token, LICENSE_PREFIX, LICENSE_DOMAIN, publicKey);
  return p && p.v === 1 && p.typ === "license" ? (p as unknown as LicensePayload) : null;
}

/** The signed list of revoked licence ids the app caches: one for all of
 * them, newest first; the app only needs ids whose licences could still apply. */
export function signRevocations(lids: string[], key: KeyObject, now = Date.now()): string {
  return signToken(REVOCATIONS_PREFIX, REVOCATIONS_DOMAIN, { v: 1, typ: "revocations", iat: now, lids }, key);
}

export function verifyRevocations(token: string, publicKey: string): string[] | null {
  const p = verifyToken(token, REVOCATIONS_PREFIX, REVOCATIONS_DOMAIN, publicKey);
  return p && Array.isArray(p.lids) ? (p.lids as unknown[]).filter((i): i is string => typeof i === "string") : null;
}

/** The Ed25519 signature a desktop-engine job ticket carries as its third
 * part (see issueTicket); the engine checks it with the public key. */
export function ticketSignature(payloadB64: string, key: KeyObject): string {
  return signText(TICKET_DOMAIN, payloadB64, key);
}

export function verifyTicketSignature(payloadB64: string, signature: string, publicKey: string): boolean {
  try {
    return verify(null, Buffer.from(TICKET_DOMAIN + payloadB64), publicKeyObject(publicKey), Buffer.from(signature, "base64url"));
  } catch {
    return false;
  }
}
