# Desktop licensing

How WipeClip Desktop knows what plan a user has, how that survives being offline, and what it cannot do. Payments (Paddle), prices and what each plan includes are unchanged: a licence names a paid tier, and `src/lib/entitlements.ts` still decides what that tier includes.

## Design

The website signs with an Ed25519 **private** key. The desktop app and its engine carry only the **public** key and can verify, never sign. Nothing on a user's machine can mint a licence.

| Piece | Where | What it does |
|---|---|---|
| Signing | `src/lib/license.ts` | Makes licences, revocation lists, and the Ed25519 signature on a desktop job ticket. Key: `LICENSE_SIGNING_KEY` (server environment only). |
| Service | `src/lib/licenseService.ts`, `src/app/api/license/*` | Who gets a licence (same plan rules as `/api/export` for the app: bought plan, free Pro trial, Lite grandfathering), device slots, revocation. |
| Database | `supabase/schema.sql` (`license_devices`, `licenses`) | Device slots and one row per issued licence (service role only). No key material. |
| Verification | `backend/app/licensing.py` | The engine verifies with the public key (`WIPECLIP_LICENSE_PUBKEY`, set by the launcher from `src-tauri/license-public-key.txt`). Pure-Python Ed25519 verification, tested against RFC 8032 vectors and against signatures made by Node. |
| Cache | OS credential store (`secure_storage.rs`) | Licence, revocation list, device id and the latest time seen. Windows Credential Manager or macOS Keychain. |
| Client | `src/lib/platform/license.ts`, `DesktopShell.tsx` | Activates, refreshes, shows the banner, and offers the saved licence to an export when the site cannot be reached. |

### Tokens

- Licence: `WCL1.<base64url payload JSON>.<base64url signature>`. Payload: licence id, account, device id, tier (`lite`, `starter`, `pro`), issued-at, `exp`, `until`, `grace`.
- The signature covers a domain prefix plus the payload text exactly as sent, so nothing is re-serialised, and a ticket or revocation list cannot be passed off as a licence.
- Free accounts get no licence. Free needs none.

### Time rules (`evaluate` in `licensing.py`)

| State | When | Effect |
|---|---|---|
| active | now <= `exp` and now <= `until` | The tier applies |
| grace | `exp` < now <= min(`exp` + grace, `until`) | The tier still applies; the app shows "connect by <date>" |
| expired | later, or now > `until` | **Free** |
| revoked | licence id is on the signed revocation list | **Free** |
| invalid | bad signature, malformed, wrong device, unknown tier | **Free** |

- `exp` is the refresh deadline (default 7 days). `until` is the end of what was paid (the account's plan end, or the end of the free trial). **The grace period covers a missed refresh, never a lapsed subscription:** past `until` there is no grace. (`until` already includes Paddle's own 3 day renewal retry window, `GRACE_DAYS` in `subscription.ts`.)
- The clock used is never earlier than the licence's issue time or the latest time this device has seen, so winding the clock back does not stretch a licence.
- Settings, server side and changeable without a release: `LICENSE_TTL_DAYS` (default 7), `LICENSE_GRACE_DAYS` (default 7, at most 30), `LICENSE_MAX_DEVICES` (default 5). The grace is written into each licence; the engine caps it at 30 days whatever a token says.

### Devices

An install makes a random id once (not derived from hardware) and activates it (`/api/license/activate`). Each account has `LICENSE_MAX_DEVICES` active installs; a further one gets `409 device_limit` with the list, and the user frees a slot with `/api/license/deactivate`. A freed install cannot silently come back: refreshing needs an active slot, so it is told `not_activated` and its saved licence is deleted.

### Revocation and refunds

- A full refund or chargeback (Paddle `adjustment` webhook) already ends the plan (`revoke_paid_credits`); it now also marks every unexpired licence of the account revoked. A cancelled or paused subscription does the same (`applySubscription`).
- Revoked licence ids are published in a signed list (`GET /api/license/revocations`). The app stores the list it last received; the engine ignores a list that is not validly signed.
- The next refresh returns `free` and the app deletes its licence.

### Where it is enforced

- **Online:** unchanged. The app asks `/api/export` for a ticket (which checks the plan, resolution and premium features); the ticket now also carries an Ed25519 signature, and the engine, when it has the public key, refuses any ticket that lacks a valid one. The old situation, where the engine accepted any well-formed ticket because it could not hold the HMAC secret, is closed.
- **Offline:** if the request to the site itself fails (not an HTTP refusal), the export uses the saved licence. The engine verifies it and takes the resolution cap and encoding from the plan (`TIER_RESOLUTION` / `TIER_COMPACT`, checked against `entitlements.ts` by a test). The app checks premium tools against the licence's tier before sending (`featuresAboveTier`). An unlock with credits needs the site.

## Turning it on

Until a public key is committed, the engine enforces nothing new (development behaviour) and licence requests answer `501`. To switch on:

1. `node scripts/license-keygen.mjs --write-public` writes the public key to `src-tauri/license-public-key.txt` and prints the private key once.
2. Set the private key as `LICENSE_SIGNING_KEY` on the website (Vercel, server environment, not exposed to the browser). Run the two new tables from `supabase/schema.sql`.
3. Ship a desktop release containing the public key. Deploy the website **before** that release: older apps ignore all of this.
4. Keep the private key somewhere safe. If it is lost or leaked, make a new pair and ship a release with the new public key; licences from the old pair stop working.

Order matters in one place: once an app with the public key is out, its engine refuses tickets without the Ed25519 part, so the website must already be issuing them (it does as soon as `LICENSE_SIGNING_KEY` is set).

## Limits

- **A determined user can still patch the app.** Anyone who edits the engine or the app can remove the check or swap the embedded public key for their own. This makes bypass deliberate instead of accidental and removes the forged-ticket and edited-licence routes; it is not DRM.
- **Offline revocation is not instant.** A machine that never reconnects keeps its plan until the licence's `exp` plus grace (default 14 days at most) or `until`, whichever is first.
- **Premium tools offline are checked in the app, not the engine.** Online they are checked by the website when it issues the ticket. Offline the engine enforces resolution and encoding only.
- **Free exports still need the site** (a ticket), as before: there is no offline Free export.
- **Several installs share one licence only up to the device limit,** and a user can move a slot by deactivating another install.
- **The engine verifier is Python code, not a vetted library.** It is verify-only (no secret), covered by the RFC 8032 vectors, cross-signed vectors from OpenSSL, and negative tests (bad signature, flipped bits, malleable S, bad keys). If the engine ever bundles `cryptography` it can be swapped for it.
- **Not tested here:** the new SQL against a real Supabase database, the routes against a real session, and a signed release build with a real key. Their logic is covered by unit tests on the pure parts (`tests/desktop/license.test.ts`, `backend/tests/test_licensing.py`) and the engine's HTTP endpoint with real ffmpeg.
