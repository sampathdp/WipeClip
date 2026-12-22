import { apiFetch, localEngine } from "./index";
import { createClient } from "@/lib/supabase/client";
import { isOfflineError, licenseAccount, licenseLooksLapsed, parseStatus, type LicenseStatus } from "./licenseState";

export { isOfflineError, licenseNotice, type LicenseStatus } from "./licenseState";

/** The desktop app's licence (see src/lib/license.ts for the design): a
 * short-lived signed token the website issues for this install, cached in the
 * OS credential store (Windows Credential Manager, macOS Keychain) through
 * the secure_storage commands. Refreshed whenever the app is online; used by
 * the export when the site can't be reached. The engine verifies it with the
 * public key only (backend/app/licensing.py): nothing here can mint one.
 */
const KEYS = {
  license: "wipeclip-license",
  revocations: "wipeclip-license-revocations",
  lastSeen: "wipeclip-license-last-seen",
  device: "wipeclip-device-id",
} as const;

async function call<T>(cmd: string, args: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}
const read = (key: string) => call<string | null>("secure_storage_get", { key }).catch(() => null);
const write = (key: string, value: string) => call<void>("secure_storage_set", { key, value });
const remove = (key: string) => call<void>("secure_storage_remove", { key }).catch(() => {});

/** This install's random id: made once, kept in the credential store. Not
 * derived from the hardware, so nothing about the machine is sent. */
export async function deviceId(): Promise<string> {
  const existing = await read(KEYS.device);
  if (existing) return existing;
  const id = crypto.randomUUID().replace(/-/g, "");
  await write(KEYS.device, id);
  return id;
}

async function deviceName(): Promise<string> {
  const { getDesktopCapabilities } = await import("./index");
  const caps = await getDesktopCapabilities().catch(() => null);
  return caps ? `WipeClip on ${caps.platform}` : "WipeClip desktop";
}

/** What is stored, in the form the engine takes. */
async function stored() {
  const [license, revocations, lastSeen, device] = await Promise.all([read(KEYS.license), read(KEYS.revocations), read(KEYS.lastSeen), deviceId()]);
  const extra = JSON.stringify({ lastSeen: Number(lastSeen) || 0, ...(revocations ? { revocations } : {}) });
  return { license, device, extra };
}

/** Remembers the latest time seen, so winding the clock back doesn't stretch
 * a licence (the engine never uses a time earlier than this). */
async function touch(now: number) {
  const prior = Number(await read(KEYS.lastSeen)) || 0;
  if (now > prior) await write(KEYS.lastSeen, String(now)).catch(() => {});
}

/** What the saved licence grants right now, as the engine decides it. Null
 * when there is no engine (a build without one). */
export async function licenseStatus(): Promise<{ status: LicenseStatus; hadLicense: boolean } | null> {
  const engine = await localEngine().catch(() => null);
  if (!engine) return null;
  const { license, device, extra } = await stored();
  const body = new FormData();
  body.append("license", license ?? "");
  body.append("device_id", device);
  body.append("license_extra", extra);
  const res = await fetch(`${engine.url}/api/license/status`, { method: "POST", body, headers: { "X-Local-Token": engine.token } }).catch(() => null);
  if (!res?.ok) return null;
  await touch(Date.now());
  return { status: parseStatus(await res.json()), hadLicense: Boolean(license) };
}

export type SyncResult =
  | { kind: "ok" }
  | { kind: "free" } // the account has no paid plan: nothing to keep
  | { kind: "deviceLimit"; devices: { device_id: string; name: string | null; last_seen_at: string }[]; max: number }
  | { kind: "deactivated" }
  | { kind: "signedOut" }
  | { kind: "offline" }
  | { kind: "unavailable" };

/** Asks the site for a fresh licence for this install: activates it the
 * first time, refreshes it after. The previous licence stays in place unless
 * the site says the plan ended, the install was removed, or it was revoked. */
export async function syncLicense(): Promise<SyncResult> {
  const device = await deviceId();
  const have = Boolean(await read(KEYS.license));
  let res: Response;
  try {
    res = await apiFetch(have ? "/api/license/refresh" : "/api/license/activate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deviceId: device, deviceName: await deviceName() }),
    });
  } catch (e) {
    if (isOfflineError(e)) return { kind: "offline" };
    throw e;
  }
  if (res.status === 401) return { kind: "signedOut" };
  if (res.status === 501) return { kind: "unavailable" };
  const data = await res.json().catch(() => null);
  if (res.status === 409 && data?.status === "device_limit") return { kind: "deviceLimit", devices: data.devices ?? [], max: data.max ?? 0 };
  if (res.status === 403 && data?.status === "not_activated") {
    // Freed from another device (or never activated): the saved licence goes.
    await Promise.all([remove(KEYS.license), remove(KEYS.revocations)]);
    return { kind: "deactivated" };
  }
  if (!res.ok || !data) return { kind: "unavailable" };
  if (data.status === "free") {
    await Promise.all([remove(KEYS.license), remove(KEYS.revocations)]);
    return { kind: "free" };
  }
  if (data.status !== "ok" || typeof data.license !== "string") return { kind: "unavailable" };
  await write(KEYS.license, data.license);
  if (typeof data.revocations === "string") await write(KEYS.revocations, data.revocations);
  if (typeof data.serverTime === "number") await touch(data.serverTime);
  return { kind: "ok" };
}

/** Frees this install's slot on the site and forgets the licence. */
export async function deactivateThisDevice(): Promise<void> {
  const device = await deviceId();
  await apiFetch("/api/license/deactivate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ deviceId: device }),
  });
  await Promise.all([remove(KEYS.license), remove(KEYS.revocations)]);
}

export interface LicenseForExport {
  license: string;
  deviceId: string;
  extra: string;
  tier: LicenseStatus["tier"];
}

/** The saved licence, if it grants a paid plan right now to the signed-in
 * account: what an export uses when the site can't be reached. */
export async function licenseForExport(): Promise<LicenseForExport | null> {
  const current = await licenseStatus();
  if (!current?.status.enforced || (current.status.status !== "active" && current.status.status !== "grace")) return null;
  const { license, device, extra } = await stored();
  if (!license) return null;
  const { data } = await createClient().auth.getSession();
  const account = licenseAccount(license);
  // A licence belongs to the account that earned it; another account on this
  // machine doesn't inherit it. (Signed-out: no session to compare.)
  if (!data.session || (account && account !== data.session.user.id)) return null;
  return { license, deviceId: device, extra, tier: current.status.tier };
}

/** The licence banner's status: asks the engine only when the saved licence
 * looks lapsed or revoked (licenseLooksLapsed), so an ordinary active licence,
 * or none, never starts the engine just to show nothing. */
export async function licenseStatusForBanner(): Promise<{ status: LicenseStatus; hadLicense: boolean } | null> {
  const [license, revocations] = await Promise.all([read(KEYS.license), read(KEYS.revocations)]);
  if (!licenseLooksLapsed(license, revocations)) return null;
  return licenseStatus();
}

/** Keeps the licence fresh: now, when the connection returns, every few
 * hours, and after sign-in. Returns the stop function. */
export function startLicenseSync(onResult?: (r: SyncResult) => void): () => void {
  let stopped = false;
  const run = () => {
    if (stopped || !navigator.onLine) return;
    syncLicense().then((r) => !stopped && onResult?.(r)).catch(() => {});
  };
  run();
  const timer = setInterval(run, 6 * 60 * 60 * 1000);
  window.addEventListener("online", run);
  const { data: sub } = createClient().auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN") run();
  });
  return () => {
    stopped = true;
    clearInterval(timer);
    window.removeEventListener("online", run);
    sub.subscription.unsubscribe();
  };
}
