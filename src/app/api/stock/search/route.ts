import { NextRequest, NextResponse } from "next/server";
import { preflight, withCors } from "@/lib/cors";
import { searchStock, stockConfigured, type StockKind } from "@/lib/stock";
import { getRequestAuth, isSupabaseConfigured } from "@/lib/supabase/server";

/** The editor's stock library search (src/lib/stock.ts): GET ?kind=photo|video
 * &q=&page=, for signed-in users (the provider's quota is shared). An empty
 * query lists popular items. */
export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured() || !stockConfigured()) {
    return withCors(request, NextResponse.json({ error: "The stock library isn't available yet." }, { status: 501 }));
  }
  const { user } = await getRequestAuth(request);
  if (!user) return withCors(request, NextResponse.json({ error: "Sign in to search the stock library." }, { status: 401 }));
  const params = request.nextUrl.searchParams;
  const kind = params.get("kind") === "video" ? "video" : ("photo" as StockKind);
  try {
    const page = await searchStock(kind, params.get("q") ?? "", Number(params.get("page") ?? 1));
    return withCors(request, NextResponse.json(page, { headers: { "Cache-Control": "private, max-age=300" } }));
  } catch (e) {
    console.error("[stock] search failed", e);
    return withCors(request, NextResponse.json({ error: "The stock library couldn't be searched. Try again in a moment." }, { status: 502 }));
  }
}

export function OPTIONS(request: NextRequest) {
  return preflight(request);
}
