import { NextRequest, NextResponse } from "next/server";
import { preflight, withCors } from "@/lib/cors";
import { stockConfigured, stockFile, type StockKind } from "@/lib/stock";
import { getRequestAuth, isSupabaseConfigured } from "@/lib/supabase/server";

/** Largest file passed on (the editor's own import limit). */
const MAX_BYTES = 300 * 1024 * 1024;

/** One stock item's file, fetched from the provider by id (GET ?kind=&id=)
 * and passed on, so the editor can add it to a project (no cross-origin
 * download, no hotlinking). Only URLs the provider's API gives for that id
 * are fetched. Signed-in users only. */
export async function GET(request: NextRequest) {
  if (!isSupabaseConfigured() || !stockConfigured()) {
    return withCors(request, NextResponse.json({ error: "The stock library isn't available yet." }, { status: 501 }));
  }
  const { user } = await getRequestAuth(request);
  if (!user) return withCors(request, NextResponse.json({ error: "Sign in to use the stock library." }, { status: 401 }));
  const params = request.nextUrl.searchParams;
  const kind = params.get("kind") === "video" ? "video" : ("photo" as StockKind);
  const id = params.get("id") ?? "";
  try {
    const file = await stockFile(kind, id);
    if (!file) return withCors(request, NextResponse.json({ error: "That item isn't available anymore." }, { status: 404 }));
    const upstream = await fetch(file.url, { cache: "no-store" });
    const length = Number(upstream.headers.get("content-length") ?? 0);
    if (!upstream.ok || !upstream.body) throw new Error(`file answered ${upstream.status}`);
    if (length > MAX_BYTES) {
      await upstream.body.cancel();
      return withCors(request, NextResponse.json({ error: "That file is too large to add." }, { status: 413 }));
    }
    const headers: Record<string, string> = {
      "Content-Type": file.type,
      "Content-Disposition": `attachment; filename="${file.name}"`,
      "Cache-Control": "private, max-age=3600",
    };
    if (length > 0) headers["Content-Length"] = String(length);
    return withCors(request, new Response(upstream.body, { headers }));
  } catch (e) {
    console.error("[stock] file failed", e);
    return withCors(request, NextResponse.json({ error: "That item couldn't be downloaded. Try again." }, { status: 502 }));
  }
}

export function OPTIONS(request: NextRequest) {
  return preflight(request);
}
