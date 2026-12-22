import { NextRequest, NextResponse } from "next/server";
import { createServiceClient, getRequestAuth, isSupabaseConfigured } from "@/lib/supabase/server";
import { preflight, withCors } from "@/lib/cors";
import { licenseSettings } from "@/lib/license.ts";
import { listDevices } from "@/lib/licenseService";

/** The account's active installs, for choosing one to free. */
export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured()) return withCors(request, NextResponse.json({ error: "Accounts aren't configured yet." }, { status: 501 }));
  const { user } = await getRequestAuth(request);
  if (!user) return withCors(request, NextResponse.json({ error: "Not signed in." }, { status: 401 }));
  const devices = await listDevices(createServiceClient(), user.id);
  return withCors(request, NextResponse.json({ devices, max: licenseSettings().maxDevices }));
}

export function OPTIONS(request: NextRequest) {
  return preflight(request);
}
