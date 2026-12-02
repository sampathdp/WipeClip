import type { NextRequest } from "next/server";
import { paddleEnvironment } from "./paddle";

export type Gateway = "paddle";

/** The visitor's country, ISO 3166 alpha-2, from the edge's geo header
 * (Vercel, or Cloudflare when it proxies the site). CHECKOUT_COUNTRY
 * overrides it, for testing localized checkout locally where neither header
 * is set. */
export function visitorCountry(request: NextRequest): string | null {
  const country =
    process.env.CHECKOUT_COUNTRY?.trim() ||
    request.headers.get("x-vercel-ip-country") ||
    request.headers.get("cf-ipcountry");
  return country ? country.toUpperCase() : null;
}

/** The checkout every visitor gets: Paddle, which is merchant of record and
 * handles their sales tax. Null until Paddle is configured. */
export function gatewayFor(): Gateway | null {
  return paddleEnvironment() !== null ? "paddle" : null;
}
