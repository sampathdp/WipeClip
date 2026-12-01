import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { REVIEW_BATCH, REVIEW_FRAMES, REVIEW_KINDS } from "@/lib/editor/cloudReview";
import { preflight, withCors } from "@/lib/cors";
import { checkRateLimit, rateLimitKeyFor } from "@/lib/rateLimit";
import { getRequestAuth, isSupabaseConfigured } from "@/lib/supabase/server";

/** Cloud AI review for the desktop app's Gaming Highlights Studio
 * (src/lib/editor/cloudReview.ts): a vision model judges a few candidate
 * moments from still frames of the user's own gameplay - what happens, its
 * kind, whether it's worth a clip, where to cut. Signed-in users only, rate
 * limited, opt-in in the app (it asks before sending anything). Frames are
 * passed through to the model and not stored or logged here.
 */
export const maxDuration = 120;

const MODEL = "claude-opus-5-5";
const MAX_FRAME_BASE64 = 200_000; // a 512 px JPEG is far smaller

const RequestSchema = z.object({
  game: z.string().max(80),
  candidates: z
    .array(
      z.object({
        id: z.string().min(1).max(64),
        times: z.array(z.number().finite().min(0)).min(2).max(REVIEW_FRAMES),
        frames: z.array(z.string().max(MAX_FRAME_BASE64).regex(/^[A-Za-z0-9+/=]+$/)).min(2).max(REVIEW_FRAMES),
        measured: z.object({
          kind: z.string().max(20),
          description: z.string().max(300),
          reasons: z.array(z.string().max(200)).max(12),
          start: z.number().finite().min(0),
          end: z.number().finite().min(0),
        }),
      })
    )
    .min(1)
    .max(REVIEW_BATCH),
});

const ResultSchema = z.object({
  results: z.array(
    z.object({
      id: z.string(),
      keep: z.boolean(),
      interest: z.number().int().min(1).max(10),
      kind: z.enum(REVIEW_KINDS),
      title: z.string(),
      description: z.string(),
      start: z.number(),
      end: z.number(),
      confidence: z.enum(["low", "medium", "high"]),
      why: z.string(),
    })
  ),
});

const SYSTEM = `You review candidate moments from a player's own gameplay recording and decide which are worth posting as short highlight clips (vertical short videos).

For each candidate you get still frames, each labelled with its time in seconds, covering the moment plus a few seconds before and after it, and what an automatic analysis measured - including sound, which you can't see in the frames (bangs, booms, sirens).

For every candidate, return:
- keep: whether it is worth a clip at all. Say no for dull or non-gameplay footage: menus, maps, loading or pause screens, inventory, cutscene text, a character walking or standing around, ordinary driving where nothing happens.
- interest: 1-3 dull, 4-6 okay, 7-8 good, 9-10 something people would rewatch (a spectacular crash, a big explosion, a close escape, a hilarious physics accident, a breathtaking view).
- kind: driving (fast or skilful driving, drifts, jumps, near misses), combat (shooting, fighting), explosion, chase (being chased, or chasing - police lights, many vehicles pursuing), npc (characters reacting, crowds, confrontations), funny (accidents, glitches, ragdolls, absurd outcomes), cinematic (scenery, beautiful shots), unexpected (sudden crashes, surprises, chain reactions), or uncertain when the frames don't show clearly what happens.
- title: a few words, like a clip title (no game names).
- description: one sentence on what visibly happens, in order. Describe only what the frames show; never invent names, missions, places, story or game titles. If the frames are unclear, say so and use low confidence.
- start and end: the clip range in seconds, chosen from the frame times shown, so the clip holds the lead-up, the main event and its outcome or reaction, without long empty stretches, and never cuts in the middle of the action. Usually 6 to 25 seconds.
- confidence: how sure you are about what happens and its kind.
- why: one sentence on why it is (or isn't) worth a clip.

Return one result per candidate, with its id.`;

export async function POST(request: NextRequest) {
  return withCors(request, await handle(request));
}

export function OPTIONS(request: NextRequest) {
  return preflight(request);
}

function fail(status: number, code: string, message: string) {
  return NextResponse.json({ detail: { code, message } }, { status });
}

async function handle(request: NextRequest) {
  if (!process.env.ANTHROPIC_API_KEY) return fail(503, "not_configured", "Cloud AI review isn't set up yet.");
  if (!isSupabaseConfigured()) return fail(501, "server_error", "Accounts aren't configured yet.");
  const { user } = await getRequestAuth(request);
  if (!user) return fail(401, "auth_required", "Sign in to use cloud AI review.");
  // About 25 hours of gameplay an hour at most (8 requests per 40 candidates per hour of video).
  if (!(await checkRateLimit(`${rateLimitKeyFor(request, user.id)}:highlight-review`, 200, 60 * 60 * 1000))) {
    return fail(429, "rate_limited", "Too many reviews for now. Try again in a while.");
  }

  let body: z.infer<typeof RequestSchema>;
  try {
    body = RequestSchema.parse(await request.json());
  } catch {
    return fail(400, "invalid", "This review request isn't valid.");
  }
  if (body.candidates.some((c) => c.frames.length !== c.times.length)) return fail(400, "invalid", "This review request isn't valid.");

  const content: Anthropic.Beta.BetaContentBlockParam[] = [{ type: "text", text: `Type of game: ${body.game || "not given"}.` }];
  for (const c of body.candidates) {
    const m = c.measured;
    content.push({
      type: "text",
      text: `Candidate ${c.id}. Measured: ${m.kind} - ${m.description}. Signals: ${m.reasons.join("; ") || "none"}. Suggested range ${m.start.toFixed(1)}-${m.end.toFixed(1)} s. Frames:`,
    });
    c.frames.forEach((data, i) => {
      content.push({ type: "text", text: `t=${c.times[i].toFixed(1)} s` });
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
    });
  }

  const client = new Anthropic();
  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      thinking: { type: "adaptive" },
      output_config: { effort: "medium", format: betaZodOutputFormat(ResultSchema) },
      system: SYSTEM,
      messages: [{ role: "user", content }],
    });
    if (response.stop_reason === "refusal") return fail(422, "refused", "The cloud AI declined to review these frames.");
    const parsed = response.parsed_output;
    if (!parsed) return fail(502, "bad_output", "The cloud AI's answer couldn't be read. Try again.");
    const ids = new Set(body.candidates.map((c) => c.id));
    return NextResponse.json({ results: parsed.results.filter((r) => ids.has(r.id)) });
  } catch (error) {
    if (error instanceof Anthropic.RateLimitError) return fail(429, "busy", "The cloud AI is busy. Try again in a minute.");
    if (error instanceof Anthropic.APIError) {
      console.error("[highlights/review] model error", error.status);
      return fail(502, "model_error", "The cloud AI couldn't review these moments. Try again.");
    }
    throw error;
  }
}
