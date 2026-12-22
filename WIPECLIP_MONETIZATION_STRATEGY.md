# WipeClip Desktop: Monetization Strategy

Audit date: 21 December 2026. App version 1.1.4, HEAD `2ab8763`.

**Nothing here changes pricing or entitlements.** Prices and tier contents below are quoted from the repository as they are today (`src/lib/credits.ts`, `src/lib/entitlements.ts`). Every proposal needs your approval before any code or price is touched.

## 1. What the app sells today

| Plan | Monthly | Yearly | AI credits (monthly / yearly) | Desktop max export | What the tier unlocks in exports |
|---|---|---|---|---|---|
| Free | n/a | n/a | n/a | 1080p | basic tools, 5 exports per day |
| Lite | $4.99 | $35.99 | 30 / 360 | 1080p | premium transitions, filters, effects; karaoke text; voice effects; auto-ducking; webcam background remove or replace |
| Starter | $9.99 | $69.99 | 100 / 1,200 | 1080p | everything in Lite plus green screen, blend modes, speed curves, masks, LUT import, curves, stabilization, video denoise and skin smoothing, GIF, audio-only, WebM, HEVC and ProRes, high quality, over 30 fps |
| Pro | $19.99 | $139.99 | 300 / 3,600 | 4K | everything above, plus custom fonts |
| Credit packs | $4.99 for 60 credits; $1.99 for 15 | | | | credits only, no tier |

Other facts from the code [code]:
- Daily export limits: 5, 20, 50, 200 (Free, Lite, Starter, Pro).
- No plan limits video length on the desktop; the cloud's 10-minute cap is for the website only.
- Voice translation and the Draft are free at any length (changed in 1.1.2).
- Export branding exists as a field but is off for every tier.
- Customers who bought a Lite pass before the 13 November change keep the Starter tools until it ends (`grandfatheredPlan`).
- Payments run through one merchant-of-record provider (commit `951255d` "exclusively use Paddle"). Subscription changes follow a documented rule set: upgrade now with proration, downgrade at renewal, yearly to monthly blocked (`changeKind`, tested in `subscriptionPlans.test.ts`).
- "Unlock with credits": a free or Lite user can pay AI credits to export once with a higher tier's tools [code, `EXPORT_UNLOCK_CREDITS`].

Observations (not recommendations to change anything yet):
- On the desktop, where the work runs on the user's own machine, the only things a plan can truly gate are tools, resolution and the AI credits for cloud features. Because AI cleanup runs locally for paid plans and spends no credits, **credits mostly pay for cloud work that the desktop no longer does.** Check whether credits still make sense as a purchase driver for desktop users.
- The entire plan structure is a feature ladder. None of the plan names tells a buyer who each is for (for example "creator", "agency").
- Pro's only extra over Starter is 4K and custom fonts. That is a thin reason to pay twice as much.

## 2. How licensing works, and where it is weak

### Activation and renewal [code]

1. The app signs in against the website; the session token is stored in the OS secure store (Credential Manager or Keychain) [code, `secureStorage.ts`].
2. On each export (and AI cleanup), the app asks the website for a **ticket**. The site works out the user's effective plan, checks resolution, premium features and the daily count, and returns a signed ticket pinned to the project hash, resolution and flags.
3. The local engine runs the job under that ticket.
4. Renewal is handled by webhooks from the payment provider into the website's database; the next ticket reflects the new plan.

### Offline behaviour

- Editing an open project works offline. Opening a new video, sign-in, AI cleanup and **export** need a connection, and a banner says so [code, `DesktopShell.tsx`].
- There is no cached licence, no grace period and no offline export. A subscriber on a plane cannot export.

### Enforcement strength: the main commercial risk

- The engine's ticket check verifies the HMAC signature only if `INTERNAL_API_SECRET` is set in its environment. The Rust launcher deliberately removes that variable from the engine's environment so cloud settings never leak into it [code, `src-tauri/src/engine.rs:172`, `backend/app/tickets.py`]. That is sensible for secret hygiene, but it means the engine can never check a signature. So the local engine accepts any well-formed ticket with `"local": true`, with any resolution, until it expires. The docs acknowledge this: "a determined user could bypass these checks" and list it as open (P1-1).
- I did not forge a ticket to prove it; I read the verification code. Treat it as a high-confidence finding from code, not an executed exploit.
- Plan limits that run purely in the page (tool badges) are also trivially bypassed in the page's own JavaScript.
- All premium tools are usable in the editor on any tier; only the export is gated [code, `entitlements.ts` header]. That is a deliberate "try before you buy" design, and it is sound **if** the export gate holds. Today it does not hold against anyone who is willing to edit their install.

How much this matters is a business call. Most customers will not tamper. But a visible bypass spreads, and any move toward lifetime or offline licences depends on a stronger design than a call to the website at export time.

## 3. Options (no implementation)

### Option A: keep as is

Accept soft enforcement. Zero cost. Leaves the offline gap and the bypass open.

### Option B: a signed licence file (recommended if you want offline use or a lifetime plan)

- The website issues a **licence token** after sign-in: plan, entitlements, issue time, expiry (for example 14 days for subscriptions), and a device identifier. It is signed with an **asymmetric key** (for example Ed25519). The app and the engine embed only the **public** key, so no secret ships.
- The app caches the token in the secure store and refreshes it in the background when online.
- The engine verifies the licence itself instead of trusting a ticket. A forged ticket no longer works without patching the binary.
- Offline: the app works fully until the licence's grace period ends, then falls back to the Free tier with a clear message.
- A cancelled or refunded plan loses its rights at the next refresh or expiry.
- It still can be defeated by someone who patches the binary. That is normal for a desktop product; the goal is to make bypass deliberate, not accidental.

Dependencies: a small key-management and signing route on the website; the verification code in the Rust shell and the Python engine; a revocation list; tests with a forged, expired and revoked token. Complexity: medium. This also fixes the stale-ticket risk if the site is down.

### Option C: device activations

Limit a licence to N devices (for example 2 for individuals, more for studios), activated through the licence service. Needed for lifetime and agency plans. Builds on B.

## 4. Lifetime licence feasibility

Technically feasible once Option B exists. The licence simply has no expiry.

Business risks to decide first:
- **Server costs that continue.** The Assistant (cloud model), the stock library, updates and model downloads cost money every month. A lifetime buyer does not pay for them. A lifetime plan should cover local features only, or exclude the Assistant and stock, or include a fixed credit grant.
- **Which tier.** A lifetime Starter-equivalent with local-only features is the safest; a lifetime Pro with 4K is a bigger giveaway.
- **Pricing evidence.** The break-even depends on how long subscribers stay. The Paddle account's subscriber metrics (active subscribers, churn, MRR) could inform it. I did not query them in this audit.
- **Updates.** Define whether it includes all future major versions or one major version. Document it in the terms.
- **Refund and chargeback exposure** is higher on a one-time payment.
- A lifetime plan lowers recurring revenue; a limited, early-adopter window is the usual way to test it.

## 5. Premium restrictions: sanity review

- **Clear:** resolution, premium tools and formats are well defined and tested (`entitlements.test.ts`).
- **Confusing:** the free tier already includes a lot of local AI (captions, voice translation, Draft, one Clean up audio per project, Enhance voice). That is a strong acquisition story for Europe; it also means upgrades must be driven by tools and output, not AI.
- **Consistency to review:** daily export counts (5, 20, 50, 200) apply to a local render that costs you nothing. They limit users without protecting cost. Consider whether they help or only annoy. Do not change without approval.
- **Credits:** see the observation above.

## 6. Agency licensing

Not present. A minimal path that reuses everything above:
1. **Seats:** a plan with N seats, each seat a device activation of one licence (Option C).
2. **Shared assets:** a **brand kit file** (logo, colours, fonts, caption style) and a **template pack** that every seat can import. Both are plain JSON plus assets, like a project file.
3. **Batch work:** a queue to export one project in several aspect ratios and languages in one go (building on the existing highlight batch export and the voice translation).
4. **Client review:** needs a server (links, comments). That is a cloud dependency; keep it optional and out of the first release.
Price it per seat per month, with an annual option. Needs the legal terms for client work and fonts and music licences.

## 7. Template marketplace architecture

Templates are today compiled into the app. A marketplace is feasible because a project is already plain JSON with media kept outside it.

- **Package:** a zip with `template.json` (a project with sources replaced by named slots such as "main video" and "logo"), a manifest (name, aspect, version, project schema version, author, licence, required tier or fonts), a preview image and optional bundled assets.
- **Import:** a new `importTemplate()` that maps the user's media into slots and creates a project; reuse the existing project open path, undo and non-destructive model. No change to the editor's model.
- **Signing and safety:** every package signed by the server; the app refuses unsigned packages, validates the JSON against the project schema, rejects scripts and external URLs, and checks asset licences.
- **Distribution:** a catalogue API on the website; the desktop app lists, previews and downloads; install is a local file.
- **Commerce:** free and paid templates. Check whether your payment provider supports payouts to third-party sellers; many merchant-of-record providers do not, in which case sellers would need a separate payout flow, or you start with first-party templates only.
- **Content rules:** a review queue, takedown policy and an asset-licence declaration (fonts, music, stock).
- **Order of work:** (1) export and import your own templates as files, (2) ship a first-party pack, (3) invite a few creators, (4) open the marketplace. Steps 1 and 2 are valuable without a marketplace.

## 8. Payment integration options

- **Keep the current provider.** A merchant of record handles EU VAT and invoices, which matters for a France and Europe focus. Staying avoids a migration.
- Things to check with it: lifetime products and one-time prices, seat quantities on a subscription, regional price display for Europe, tax-inclusive prices, and refunds that automatically revoke a licence (a webhook the licence service should consume).
- Do not integrate a second provider unless the first cannot do marketplace payouts or lifetime sales.
- The review rule in the project notes forbids third-party brand names and watermark wording in public copy; keep that in any new store pages and template listings.

## 9. Suggested order

1. Decide the enforcement policy (A or B). If B, build the licence file first; it unblocks offline use, lifetime and agency plans.
2. Add a first-party brand kit and template import and export (they are paid-tier hooks and prerequisites for agency and marketplace).
3. Add AI features that run locally and are clearly Starter or Pro (see the technical roadmap), instead of adding more credit-gated cloud work.
4. Only then consider lifetime, agency and a marketplace.
