import { NextRequest, NextResponse } from "next/server";
import { createServiceClient, getRequestAuth, isSupabaseConfigured } from "@/lib/supabase/server";
import { preflight, withCors } from "@/lib/cors";
import { checkRateLimit, rateLimitKeyFor } from "@/lib/rateLimit";
import { deactivateDevice, DEVICE_ID } from "@/lib/licenseService";

/** Frees one of the account's install slots (this one or another) and
 * revokes that install's licences. Body: { deviceId }. */
export async function POST(request: NextRequest) {
  return withCors(request, await handle(request));
}

export function OPTIONS(request: NextRequest) {
  return preflight(request);
}

async function handle(request: NextRequest) {
  if (!isSupabaseConfigured()) return NextResponse.json({ error: "Accounts aren't configured yet." }, { status: 501 });
  const { user } = await getRequestAuth(request);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!(await checkRateLimit(`${rateLimitKeyFor(request, user.id)}:license`, 60, 60 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many requests." }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as { deviceId?: unknown } | null;
  if (typeof body?.deviceId !== "string" || !DEVICE_ID.test(body.deviceId)) {
    return NextResponse.json({ error: "Invalid device." }, { status: 400 });
  }
  const done = await deactivateDevice(createServiceClient(), user.id, body.deviceId);
  return NextResponse.json({ ok: true, deactivated: done });
}
