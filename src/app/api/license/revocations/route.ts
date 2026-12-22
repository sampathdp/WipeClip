import { NextRequest, NextResponse } from "next/server";
import { createServiceClient, isSupabaseConfigured } from "@/lib/supabase/server";
import { preflight, withCors } from "@/lib/cors";
import { signingKey } from "@/lib/license.ts";
import { revocationList } from "@/lib/licenseService";

/** The signed list of revoked licence ids. Public on purpose: it holds only
 * random ids and a signature, and an app with no session can still fetch it. */
export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured() || !signingKey()) return withCors(request, NextResponse.json({ error: "Licences aren't configured." }, { status: 501 }));
  const list = await revocationList(createServiceClient());
  return withCors(request, NextResponse.json({ revocations: list }, { headers: { "Cache-Control": "public, max-age=60" } }));
}

export function OPTIONS(request: NextRequest) {
  return preflight(request);
}
