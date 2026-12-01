# Billing setup (Supabase + Payments.lk + Paddle)

Everything is wired in code with placeholder env vars. Nothing works until
these are filled in with real values.

## 1. Supabase

1. Create a project at supabase.com.
2. Project Settings -> API: copy the Project URL and `anon` `public` key
   into `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
   Copy the `service_role` `secret` key into `SUPABASE_SERVICE_ROLE_KEY`
   (server-only - never expose this to the browser or commit it).
3. Authentication -> Providers: Email should be on by default. Under
   Authentication -> URL Configuration, add your site URL and
   `<site>/auth/callback` as a redirect URL (add `http://localhost:3000/**`
   too for local dev).
4. SQL Editor -> New query: paste and run `supabase/schema.sql` in full.
   This creates `profiles`, `credit_transactions`,
   `processed_webhook_events`, the credit RPC functions, and RLS policies.

That's it for Supabase - signing in with a new email (any provider) auto-
creates a `profiles` row with 2 free credits via the `on_auth_user_created`
trigger.

### Google sign-in

The sign-in page's "Continue with Google" button needs a Google OAuth
client, then a couple minutes wiring it into Supabase:

1. [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
   -> Create Credentials -> OAuth client ID -> Web application.
2. Authorized redirect URI: `https://<your-project-ref>.supabase.co/auth/v1/callback`
   (Supabase's own callback, not this app's - find the exact URL on the
   Supabase provider settings page below, it's shown there).
3. Copy the generated Client ID and Client Secret.
4. Supabase dashboard -> Authentication -> Providers -> Google: paste them
   in and enable the provider.

No separate env vars needed in this app - Supabase holds the Google
credentials and this app just calls `signInWithOAuth({ provider: "google" })`.

## 2. Payments.lk (sandbox first)

Guide: https://payments.lk/developers/guide. Payments.lk is Payable's
startup brand; it charges in Sri Lankan rupees only and uses a hosted
checkout, so card details never touch this app.

1. Apply at https://payments.lk/apply - the dashboard opens straight away
   and sandbox keys work before approval.
2. Dashboard -> Developers -> **Create sandbox secret key**. It starts
   `sk_test_`. Put it in `PAYMENTS_LK_SECRET_KEY` (server-only).
3. Dashboard -> Developers -> add a webhook endpoint:
   `https://<your-domain>/api/webhooks/payments-lk`. Copy its signing
   secret (`whsec_...`) into `PAYMENTS_LK_WEBHOOK_SECRET`. The handler acts
   on `payment.succeeded`, `payment.failed` and `checkout.expired`.
   Before you have a public URL, point sandbox events at the test inbox on
   the Developers page, or tunnel localhost with `ngrok`.
4. Re-run `supabase/schema.sql` - it adds the `payment_orders` table,
   `profiles.plan_expires_at`, and the new `grant_paid_credits` signature.
   Everything in it is safe to re-run.
5. Test: sign in, open `/pricing`, buy any plan. On the sandbox checkout
   use a test card from the Developers page - expiry **01/39 approves**,
   **05/39 declines**. No money moves. The webhook should credit the
   account and set `payment_orders.status = 'paid'`.
6. Go live once approved: create a live key (`sk_live_`) and a live webhook
   endpoint with its own secret, and swap both env vars. Nothing else
   changes.

Prices: the amount charged is `amountCents` (whole cents of LKR) in
`PLANS` in `src/lib/credits.ts`; `priceLabel` is display only. The
credits granted come from the same `PLANS` entry, recorded on the order
row when checkout starts.

Starter and Pro are **30-day passes**, not subscriptions: Payments.lk has
no subscription object (automatic renewals would need saved cards, which
require Payable's Advanced plan). Each purchase grants the credits and
sets `plan` + `plan_expires_at`; `src/lib/plan.ts` reads an expired pass
as `free`. Buying the same tier again early extends it by 30 days.

## 3. Paddle (international, sandbox first)

Sri Lankan visitors (by the edge's geo header, `x-vercel-ip-country` or
`cf-ipcountry`) keep paying through Payments.lk. Everyone else pays through
Paddle, which is Merchant of Record and handles their VAT/sales tax. The
choice is made server side in `src/lib/checkoutGateway.ts`; until Paddle's
keys are set, everyone gets Payments.lk. Set `CHECKOUT_COUNTRY=US` (or
`LK`) locally to test either path.

1. In a Paddle **sandbox** account, create one product per plan and a
   USD price for each `PLANS` entry in `src/lib/credits.ts`, at its
   `usdCents`. Put each price ID (`pri_...`) in `PADDLE_PRICE_<PLAN>`
   (e.g. `PADDLE_PRICE_STARTER_YEARLY`). Lite, Starter and Pro are
   **subscriptions**: once the products exist (with any price),
   `scripts/paddle-prices.ts` creates their monthly and yearly recurring
   prices, with the same amounts in euros for the euro countries and
   `tax_mode: location` (VAT included in Europe), and prints the new
   `PADDLE_PRICE_*` lines. Run it dry first, then with `--apply`. The
   AI Credit Pack (`payg`) stays a one-time price.
2. Developer tools -> Authentication: create an API key
   (`pdl_sdbx_apikey_...`, needs transaction, subscription, price and
   customer portal session write) into `PADDLE_API_KEY`,
   and a client-side token (`test_...`) into `PADDLE_CLIENT_TOKEN`. Set
   `PADDLE_ENVIRONMENT=sandbox`; it is required once any Paddle key is set
   and must match both key prefixes, or the app errors instead of guessing.
3. Developer tools -> Notifications: add a destination for
   `https://<your-domain>/api/webhooks/paddle` with the
   `transaction.completed`, `adjustment.created`, `adjustment.updated`
   and every `subscription.*` event (the adjustment events take back
   credits on refunds and chargebacks; the subscription events keep the
   account's renewal date, cancellation and plan current). Copy its secret
   key into
   `PADDLE_WEBHOOK_SECRET`.
4. The webhook only accepts deliveries from Paddle's published IPs,
   fetched from `https://sandbox-api.paddle.com/ips` or
   `https://api.paddle.com/ips` (cached for an hour, never hard-coded).
   The real sender is found behind Cloudflare automatically (src/lib/clientIp.ts).
5. Re-run `supabase/schema.sql` - it adds `payment_orders.provider`,
   `payment_orders.currency`, `profiles.paddle_customer_id`, the
   `profiles.paddle_subscription_*` columns and
   `grant_subscription_period`.
6. Checkout -> Checkout settings: set the default payment link to your
   pricing page (sandbox accepts localhost).
7. Test: with `CHECKOUT_COUNTRY=US`, sign in, open `/pricing`, buy a plan.
   The cards show Paddle's localized prices (`Paddle.PricePreview`), and
   Paddle's one-page overlay opens; pay with card `4242 4242 4242 4242`,
   any future expiry, CVC `100`. It redirects to `/welcome`. The webhook
   should credit the account, set the order to `paid` (recording the
   currency and total actually charged) and record
   `profiles.paddle_customer_id`.

Going live: once sandbox passes, create the same products and prices in
the live account and swap every `PADDLE_*` value for its live counterpart
(`PADDLE_ENVIRONMENT=production`, `pdl_live_apikey_...`, `live_...`, the
live destination's secret, live `pri_...` IDs) - no code changes. Country
price overrides added to a price in Paddle appear on `/pricing`
automatically. Live checkout also needs an approved
domain and a default payment link on that domain.

### Subscriptions

Outside Sri Lanka, Lite, Starter and Pro are subscriptions that Paddle
renews on its own (`src/lib/subscription.ts`). Access still comes from
`profiles.plan` and `plan_expires_at`: the first payment and every
renewal set the expiry to the end of the billing period Paddle charged
for, plus 3 days of grace while Paddle retries a failed renewal, so a
subscription that stops paying simply runs out. Renewals
(`subscription_recurring`) and immediate plan changes
(`subscription_update`) are recorded as `payment_orders` rows by the
webhook, so refunds of them work like any other order.

The profile page cancels (at the end of the paid period), resumes, and
opens Paddle's customer portal for the payment method and invoices
(`/api/subscription`). The pricing page changes plan: a higher tier or
monthly-to-yearly starts at once and Paddle charges the prorated
difference; a lower tier on the same cycle starts at the next renewal;
yearly-to-monthly is refused until the year ends. A second checkout
while a subscription is live is refused, so nobody pays twice.

The pricing page reads whether the prices recur from
`Paddle.PricePreview`, so it keeps showing pass wording until the
`PADDLE_PRICE_*` vars point at recurring prices. Switching over:
1. re-run `supabase/schema.sql`;
2. add the `subscription.*` events to the webhook destination and the
   API key permissions above;
3. run `scripts/paddle-prices.ts --apply` and set the printed
   `PADDLE_PRICE_*` values, then redeploy.
The old one-time prices can then be archived in Paddle.

`usdCents`, `priceLabel` and the Paddle catalog price must agree. Refunds
are issued in the Paddle dashboard. An approved full refund or any
chargeback takes back the order's credits and ends its pass (stopping at 0
credits, since spent credits can't be recovered); a partial refund takes
back its share of the credits. A Payments.lk payment that becomes
`refunded` or `disputed` does the same in full; for a partial Payments.lk
refund use "Remove credits" on the account's admin page.

## How a purchase actually grants credits

`/pricing` -> `POST /api/checkout` (inserts a `payment_orders` row with
user, plan, credits and LKR amount, then creates a Payments.lk checkout
with `reference` = that row's id and `Idempotency-Key: order-<id>`) ->
user pays on the hosted checkout -> Payments.lk calls
`POST /api/webhooks/payments-lk` -> `Payments-Signature` verified
(HMAC-SHA256 of `<t>.<raw body>`, 5-minute tolerance) -> order looked up
by `reference` -> `grant_paid_credits` RPC, deduped by payment id so a
retried webhook can't double-grant. The browser's return to `successUrl`
never grants anything.

## Closing the direct-call bypass

`/api/process` (Next.js) is the only path that checks and spends credits
before handing the job to the FastAPI backend's `/api/video/process`. Left
alone, the backend endpoint would still be reachable directly by anyone who
has its URL, skipping credits entirely - the backend has open CORS and no
auth of its own.

Set `INTERNAL_API_SECRET` to the same random value in both `.env.local`
(frontend) and `backend/.env` (generate one with `openssl rand -hex 32`)
before relying on this for real revenue. With it set, the backend rejects
any `/api/video/process` call that doesn't carry the matching
`X-Internal-Process-Secret` header - which only `/api/process` sends. Left
unset (the default), both sides skip the check, which is fine for local
dev but means the bypass is open until you set it.
