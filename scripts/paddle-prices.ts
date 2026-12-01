// Creates the subscription prices for Lite, Starter and Pro in Paddle:
// a monthly or yearly billing cycle at each plan's usdCents (src/lib/credits.ts),
// with the same amount in euros for the euro countries. tax_mode "location"
// makes the euro prices VAT inclusive (what European buyers expect to see)
// while the US dollar price stays tax exclusive.
//
// Each new price goes on the product of the plan's current price
// (PADDLE_PRICE_<PLAN>), so run it with the environment's Paddle keys and
// current price IDs loaded, e.g.
//
//   node --experimental-strip-types --no-warnings --env-file=.env.paddle scripts/paddle-prices.ts           dry run: shows what it would create
//   node --experimental-strip-types --no-warnings --env-file=.env.paddle scripts/paddle-prices.ts --apply   creates the prices
//
// It prints the PADDLE_PRICE_<PLAN>=pri_... lines to set afterwards (Vercel
// env vars, then redeploy). The old one-time prices are left alone: orders
// already paid with them keep resolving. Archive them in the Paddle
// dashboard once nothing points at them.

import { PLANS, type PlanKey } from "../src/lib/credits.ts";

const apply = process.argv.includes("--apply");
const apiKey = process.env.PADDLE_API_KEY?.trim();
const environment = process.env.PADDLE_ENVIRONMENT?.trim();
if (!apiKey || (environment !== "sandbox" && environment !== "production")) {
  console.error("Set PADDLE_API_KEY and PADDLE_ENVIRONMENT (sandbox or production).");
  process.exit(1);
}
if ((apiKey.startsWith("pdl_sdbx_") ? "sandbox" : "production") !== environment) {
  console.error(`PADDLE_API_KEY doesn't belong to the ${environment} environment.`);
  process.exit(1);
}
const base = environment === "sandbox" ? "https://sandbox-api.paddle.com" : "https://api.paddle.com";

/** The euro area's EU members (Bulgaria from 2026). */
const EURO_COUNTRIES = ["AT", "BE", "BG", "CY", "DE", "EE", "ES", "FI", "FR", "GR", "HR", "IE", "IT", "LT", "LU", "LV", "MT", "NL", "PT", "SI", "SK"];

async function paddle<T>(path: string, init: { method: string; body?: unknown } = { method: "GET" }): Promise<T> {
  const res = await fetch(`${base}${path}`, {
    method: init.method,
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", "Paddle-Version": "1" },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`${init.method} ${path}: ${json?.error?.detail ?? res.status}`);
  return json.data as T;
}

const plans = (Object.keys(PLANS) as PlanKey[]).filter((k) => PLANS[k].tier !== null);
const lines: string[] = [];

for (const key of plans) {
  const plan = PLANS[key];
  const current = process.env[`PADDLE_PRICE_${key.toUpperCase()}`]?.trim();
  if (!current) {
    console.error(`PADDLE_PRICE_${key.toUpperCase()} isn't set: it names the product the new price goes on.`);
    process.exit(1);
  }
  const existing = await paddle<{ product_id: string; billing_cycle: unknown; unit_price: { amount: string } }>(`/prices/${current}`);
  const interval = plan.period === "year" ? "year" : "month";
  const body = {
    product_id: existing.product_id,
    description: `${plan.label} ${interval === "year" ? "yearly" : "monthly"} subscription`,
    name: `${plan.label} (${interval === "year" ? "yearly" : "monthly"})`,
    billing_cycle: { interval, frequency: 1 },
    tax_mode: "location",
    unit_price: { amount: String(plan.usdCents), currency_code: "USD" },
    unit_price_overrides: [{ country_codes: EURO_COUNTRIES, unit_price: { amount: String(plan.usdCents), currency_code: "EUR" } }],
    custom_data: { plan: key },
  };
  const money = (plan.usdCents / 100).toFixed(2);
  console.log(
    `${key}: ${existing.billing_cycle ? "recurring" : "one-time"} ${current} ($${Number(existing.unit_price.amount) / 100}) -> ` +
      `$${money} / €${money} every ${interval} on ${existing.product_id}`
  );
  if (apply) {
    const created = await paddle<{ id: string }>("/prices", { method: "POST", body });
    lines.push(`PADDLE_PRICE_${key.toUpperCase()}=${created.id}`);
  }
}

if (apply) {
  console.log("\nSet these, then redeploy:\n" + lines.join("\n"));
} else {
  console.log("\nDry run. Add --apply to create these prices.");
}
