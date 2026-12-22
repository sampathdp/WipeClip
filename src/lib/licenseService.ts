import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { accessPlan, effectivePlan, grandfatheredPlan } from "./plan.ts";
import { trialEndsAt } from "./launch.ts";
import { issueLicense, licenseSettings, signRevocations, signingKey, LICENSED_TIERS, type LicensedTier } from "./license.ts";

/** The licence service behind /api/license/*: who gets a licence, for which
 * device, and how a licence is taken back. The signing and the trust rules
 * are in license.ts and backend/app/licensing.py. Payments are untouched:
 * the plan comes from the same profile columns the Paddle webhook already
 * maintains (profiles.plan / plan_expires_at), read the way /api/export
 * reads them for the app, so a licence never grants more than a ticket would.
 */

export const DEVICE_ID = /^[A-Za-z0-9_-]{16,64}$/;

export interface Grant {
  tier: LicensedTier;
  /** End of what was paid (or of the trial), or null for no end. */
  until: Date | null;
}

/** The tier a profile is entitled to on the desktop app, with where it ends.
 * `grandfathered` is effectivePlan after the Lite grandfathering (see
 * grandfatheredPlan); null means "not looked up", treated as unchanged. */
export function grantFor(
  profile: { plan: string; plan_expires_at: string | null; created_at: string | null },
  grandfathered: string | null = null
): Grant | null {
  const bought = effectivePlan(profile);
  const access = accessPlan(profile);
  // Pro from the free trial ends with the trial, unless Pro itself was bought.
  const trialOnly = access === "pro" && bought !== "pro";
  const plan = trialOnly ? "pro" : (grandfathered ?? bought);
  if (!(LICENSED_TIERS as readonly string[]).includes(plan)) return null;
  const until = trialOnly ? trialEndsAt(profile.created_at) : profile.plan_expires_at ? new Date(profile.plan_expires_at) : null;
  return { tier: plan as LicensedTier, until };
}

export interface DeviceRow {
  device_id: string;
  name: string | null;
  last_seen_at: string;
}

export type IssueResult =
  | { status: "ok"; license: string; revocations: string; plan: LicensedTier; until: number | null; expiresAt: number; serverTime: number }
  /** Nothing to license: the account is on the Free tier. */
  | { status: "free" }
  | { status: "device_limit"; devices: DeviceRow[]; max: number }
  | { status: "not_activated" }
  | { status: "unavailable" };

/** Issues (or renews) the licence for one install. `activate` registers the
 * install first, within the account's device limit; a refresh only works for
 * an install that is already active, so a deactivated one cannot come back
 * by refreshing. */
export async function issueForDevice(
  admin: SupabaseClient,
  userId: string,
  device: { id: string; name?: string | null },
  activate: boolean
): Promise<IssueResult> {
  const key = signingKey();
  if (!key) return { status: "unavailable" };

  const { data: profile } = await admin.from("profiles").select("plan, plan_expires_at, created_at").eq("id", userId).single();
  if (!profile) return { status: "free" };
  const grant = grantFor(profile, await grandfatheredPlan(admin, userId, effectivePlan(profile)));
  if (!grant) {
    // A plan that ended: what was issued stops applying now, not at its expiry.
    await revokeLicenses(admin, userId, "plan_ended");
    return { status: "free" };
  }

  const settings = licenseSettings();
  const { data: row } = await admin
    .from("license_devices")
    .select("device_id, deactivated_at")
    .eq("user_id", userId)
    .eq("device_id", device.id)
    .maybeSingle();
  const active = Boolean(row && !row.deactivated_at);
  if (!active) {
    if (!activate) return { status: "not_activated" };
    const { data: others } = await admin
      .from("license_devices")
      .select("device_id, name, last_seen_at")
      .eq("user_id", userId)
      .is("deactivated_at", null)
      .order("last_seen_at", { ascending: false });
    if ((others?.length ?? 0) >= settings.maxDevices) return { status: "device_limit", devices: others ?? [], max: settings.maxDevices };
    const { error } = await admin.from("license_devices").upsert({
      user_id: userId,
      device_id: device.id,
      name: device.name?.slice(0, 80) ?? null,
      activated_at: new Date().toISOString(),
      last_seen_at: new Date().toISOString(),
      deactivated_at: null,
    });
    if (error) throw new Error(error.message);
  } else {
    await admin
      .from("license_devices")
      .update({ last_seen_at: new Date().toISOString(), ...(device.name ? { name: device.name.slice(0, 80) } : {}) })
      .eq("user_id", userId)
      .eq("device_id", device.id);
  }

  const now = Date.now();
  const { token, payload } = issueLicense({ id: randomUUID(), userId, deviceId: device.id, plan: grant.tier, until: grant.until, now, settings }, key);
  const { error: insertErr } = await admin.from("licenses").insert({
    id: payload.lid,
    user_id: userId,
    device_id: device.id,
    plan: grant.tier,
    issued_at: new Date(now).toISOString(),
    expires_at: new Date(payload.exp + payload.grace * 1000).toISOString(),
  });
  if (insertErr) throw new Error(insertErr.message);
  // Housekeeping: licences past their grace can no longer apply or matter.
  await admin.from("licenses").delete().eq("user_id", userId).lt("expires_at", new Date(now).toISOString());

  return {
    status: "ok",
    license: token,
    revocations: await revocationList(admin),
    plan: grant.tier,
    until: payload.until,
    expiresAt: payload.exp,
    serverTime: now,
  };
}

/** Takes back every licence of an account (or one install): a refund, a
 * chargeback, a cancelled plan, a freed device. A running app learns of it
 * from the signed revocation list or its next refresh; one that stays
 * offline keeps working until its licence's expiry and grace run out. */
export async function revokeLicenses(admin: SupabaseClient, userId: string, reason: string, deviceId?: string): Promise<void> {
  let q = admin
    .from("licenses")
    .update({ revoked_at: new Date().toISOString(), revoke_reason: reason })
    .eq("user_id", userId)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString());
  if (deviceId) q = q.eq("device_id", deviceId);
  const { error } = await q;
  // Never fails the caller (a payment webhook): the next refresh still ends the plan.
  if (error) console.error("Could not revoke licences", error.message);
}

/** Frees one install's slot and revokes its licences. */
export async function deactivateDevice(admin: SupabaseClient, userId: string, deviceId: string): Promise<boolean> {
  const { data, error } = await admin
    .from("license_devices")
    .update({ deactivated_at: new Date().toISOString() })
    .eq("user_id", userId)
    .eq("device_id", deviceId)
    .is("deactivated_at", null)
    .select("device_id");
  if (error) throw new Error(error.message);
  await revokeLicenses(admin, userId, "device_deactivated", deviceId);
  return (data?.length ?? 0) > 0;
}

export async function listDevices(admin: SupabaseClient, userId: string): Promise<DeviceRow[]> {
  const { data } = await admin
    .from("license_devices")
    .select("device_id, name, last_seen_at")
    .eq("user_id", userId)
    .is("deactivated_at", null)
    .order("last_seen_at", { ascending: false });
  return data ?? [];
}

/** The signed list of revoked licences that could still apply. */
export async function revocationList(admin: SupabaseClient): Promise<string> {
  const key = signingKey();
  if (!key) throw new Error("LICENSE_SIGNING_KEY is not set.");
  const { data } = await admin.from("licenses").select("id").not("revoked_at", "is", null).gt("expires_at", new Date().toISOString());
  return signRevocations((data ?? []).map((r: { id: string }) => r.id), key);
}
