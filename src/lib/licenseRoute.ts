import { NextResponse, type NextRequest } from "next/server";
import { createServiceClient, getRequestAuth, isSupabaseConfigured } from "@/lib/supabase/server";
import { preflight, withCors } from "@/lib/cors";
import { checkRateLimit, rateLimitKeyFor } from "@/lib/rateLimit";
import { DEVICE_ID, issueForDevice } from "@/lib/licenseService";

export function licenseOptions(request: NextRequest) {
  return preflight(request);
}

/** Shared by /api/license/activate and /api/license/refresh. Body:
 * { deviceId, deviceName? }. Answers { status, ... } (see IssueResult): an
 * "ok" carries the licence, the signed revocation list and the server time. */
export async function handleIssue(request: NextRequest, activate: boolean) {
  return withCors(request, await run(request, activate));
}

async function run(request: NextRequest, activate: boolean) {
  if (!isSupabaseConfigured()) return NextResponse.json({ error: "Accounts aren't configured yet." }, { status: 501 });
  const { user } = await getRequestAuth(request);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!(await checkRateLimit(`${rateLimitKeyFor(request, user.id)}:license`, 60, 60 * 60 * 1000))) {
    return NextResponse.json({ error: "Too many requests. Try again later." }, { status: 429 });
  }
  const body = (await request.json().catch(() => null)) as { deviceId?: unknown; deviceName?: unknown } | null;
  if (typeof body?.deviceId !== "string" || !DEVICE_ID.test(body.deviceId)) {
    return NextResponse.json({ error: "Invalid device." }, { status: 400 });
  }
  const name = typeof body.deviceName === "string" ? body.deviceName : null;
  const result = await issueForDevice(createServiceClient(), user.id, { id: body.deviceId, name }, activate);
  switch (result.status) {
    case "unavailable":
      return NextResponse.json({ status: "unavailable", error: "Licences aren't configured." }, { status: 501 });
    case "device_limit":
      return NextResponse.json(result, { status: 409 });
    case "not_activated":
      return NextResponse.json(result, { status: 403 });
    default:
      return NextResponse.json(result);
  }
}
