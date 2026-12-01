// Run with: npm run desktop:test:js
// Gaming Highlights Studio scoring (src/lib/editor/gameplay.ts) on made-up
// engine evidence: kinds of moment, ranking, priorities, boundaries,
// merging, and moments that must not be suggested.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DURATION_PRESETS, GAME_PROFILES, gameProfile } from "../../src/lib/editor/gameProfiles.ts";
import { DEFAULT_STUDIO, binned, findMoments, mergeMoments, reanalyzeMoment, refitMoment, type GameMoment, type GameplayAnalysis } from "../../src/lib/editor/gameplay.ts";

/** A repeatable wobble in -1..1. */
function noise(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return (s / 2 ** 32) * 2 - 1;
  };
}

type Pic = { camera: number; action: number; flash: number; fire: number; color: number; cut: number };
type Snd = { db: number; low: number };

/** Evidence as the engine reports it: picture at 4 per second, sound every
 * 0.25 s, from per-time functions; walking around by default (slow camera,
 * a little action, ordinary color, sound at -30 dB). */
function analysis(
  duration: number,
  pic: (t: number) => Partial<Pic> = () => ({}),
  snd: ((t: number) => Partial<Snd>) | null = () => ({}),
  impulses: number[] = []
): GameplayAnalysis {
  const n = noise(7);
  const p: GameplayAnalysis["picture"] = { times: [], motion: [], action: [], camera: [], flash: [], fire: [], color: [], luma: [], cut: [], cx: [], cy: [], spread: [] };
  for (let t = 0; t < duration; t += 0.25) {
    const v = { camera: 0.05 + 0.02 * n(), action: 0.004 + 0.001 * n(), flash: 0, fire: 0.002, color: 0.3 + 0.02 * n(), cut: 0.02, ...pic(t) };
    p.times.push(t);
    p.motion.push(v.action * 2);
    p.action.push(Math.max(0, v.action));
    p.camera.push(Math.max(0, v.camera));
    p.flash.push(v.flash);
    p.fire.push(v.fire);
    p.color.push(v.color);
    p.luma.push(0.4);
    p.cut.push(v.cut);
    p.cx.push(0.5);
    p.cy.push(0.5);
    p.spread.push(0.2);
  }
  let sound: GameplayAnalysis["sound"] = null;
  if (snd) {
    const db: number[] = [];
    const low: number[] = [];
    for (let t = 0; t < duration; t += 0.25) {
      const v = { db: -30 + 1.5 * n(), low: 0.3, ...snd(t) };
      db.push(v.db);
      low.push(v.low);
    }
    sound = { hop: 0.25, db, low, flux: db.map(() => 0), impulses };
  }
  return { version: 1, duration, width: 1920, height: 1080, fps: 4, picture: p, hud: [], sound, stats: { scanSeconds: 0, listenSeconds: 0, samples: p.times.length } };
}

const within = (t: number, a: number, b: number) => t >= a && t < b;
const find = (ms: GameMoment[], t: number) => ms.find((m) => m.start <= t && m.end >= t);

/** Five minutes with one of each kind the fast analysis can find. */
function session(): GameplayAnalysis {
  const shots: number[] = [];
  for (let t = 180; t < 184; t += 0.4) shots.push(Math.round(t * 1000) / 1000);
  return analysis(
    300,
    (t) => ({
      ...(within(t, 60, 75) ? { camera: 0.5 } : {}), // a fast drive
      ...(within(t, 112, 120) ? { camera: 0.55 } : within(t, 120, 124) ? { camera: 0.01 } : {}), // a drive that ends abruptly
      ...(within(t, 180, 184) ? { action: 0.02, flash: within(t % 0.4, 0, 0.25) ? 0.08 : 0 } : {}), // a firefight
      ...(within(t, 220, 221) ? { flash: 0.25, fire: 0.09, action: 0.03 } : within(t, 221, 224) ? { fire: 0.06, action: 0.02 } : {}), // an explosion
      ...(within(t, 250, 262) ? { color: 0.7, camera: 0.06, action: 0.002 } : {}), // a scenic shot, quiet
    }),
    (t) => ({
      ...(within(t, 120, 121.5) ? { db: -10, low: 0.75 } : {}),
      ...(within(t, 180, 184) ? { db: -14 } : {}),
      ...(within(t, 220, 222.5) ? { db: -8, low: 0.85 } : {}),
      ...(within(t, 250, 262) ? { db: -40 } : {}),
    }),
    shots
  );
}

test("binned keeps the strongest sample per bin and fills gaps", () => {
  assert.deepEqual(Array.from(binned([0, 0.25, 1.5], [1, 3, 2], 4)), [3, 3, 3, 2]);
});

test("each kind of moment in a session is found and named from its evidence", () => {
  const { moments, notes } = findMoments(session(), 0, { ...DEFAULT_STUDIO, profile: "open-world" });
  const drive = find(moments, 68);
  assert.ok(drive, "fast drive");
  assert.equal(drive.category, "driving");
  assert.match(drive.description, /^Fast movement/);
  const crash = find(moments, 120);
  assert.ok(crash, "drive that stops");
  assert.ok(["driving", "unexpected"].includes(crash.category));
  assert.match(crash.description, /stop/);
  assert.ok(crash.end >= 122, "keeps what happens after the stop");
  const fight = find(moments, 182);
  assert.ok(fight, "firefight");
  assert.equal(fight.category, "combat");
  assert.match(fight.description, /sharp bangs/);
  const boom = find(moments, 220.5);
  assert.ok(boom, "explosion");
  assert.equal(boom.category, "explosion");
  assert.ok(boom.end >= 223, "doesn't end on the bang");
  const view = find(moments, 256);
  assert.ok(view, "a quiet scenic shot is still suggested");
  assert.equal(view.category, "cinematic");
  for (const m of moments) {
    assert.ok(m.reasons.length > 0, "every moment says why");
    assert.ok(m.score > 0 && m.score <= 1);
    for (const v of Object.values(m.scores)) assert.ok(v >= 0 && v <= 1);
  }
  assert.ok(notes.some((n) => /Not searched yet: Characters, Funny/.test(n)));
});

test("clips follow the duration preset and never overlap", () => {
  for (const duration of ["quick", "short", "standard", "extended"] as const) {
    const { moments } = findMoments(session(), 0, { ...DEFAULT_STUDIO, duration });
    const { min, max } = DURATION_PRESETS[duration];
    const sorted = [...moments].sort((a, b) => a.start - b.start);
    for (const [i, m] of sorted.entries()) {
      assert.ok(m.end - m.start <= max * 1.25 + 0.01, `${duration}: ${m.end - m.start}s`);
      assert.ok(m.end - m.start >= Math.min(min, 4) - 0.01, `${duration}: ${m.end - m.start}s`);
      assert.ok(m.peak >= m.start && m.peak <= m.end);
      if (i > 0) assert.ok(m.start >= sorted[i - 1].end - 0.01, `${duration}: overlap`);
    }
  }
});

test("the user's priorities decide what's suggested", () => {
  const off = findMoments(session(), 0, { ...DEFAULT_STUDIO, priorities: { combat: 0 } });
  assert.ok(!off.moments.some((m) => m.category === "combat"));
  const only = findMoments(session(), 0, { ...DEFAULT_STUDIO, priorities: { driving: 0, combat: 2, explosion: 0, cinematic: 0, unexpected: 0 } });
  assert.equal(only.moments[0].category, "combat");
});

test("profiles weigh kinds differently with the same detector", () => {
  const racing = findMoments(session(), 0, { ...DEFAULT_STUDIO, profile: "racing" });
  assert.ok(racing.moments.every((m) => gameProfile("racing").categories.includes(m.category as never) || m.category === "uncertain"));
  const shooter = findMoments(session(), 0, { ...DEFAULT_STUDIO, profile: "shooter" });
  assert.equal(shooter.moments[0].category, "combat");
  for (const p of GAME_PROFILES) assert.ok(p.categories.length > 0 && p.label && !/\d{4}/.test(p.label));
});

test("a long still stretch suggests nothing", () => {
  const still = analysis(600, () => ({ camera: 0, action: 0, color: 0.2 }), () => ({ db: -45 }));
  assert.equal(findMoments(still, 0).moments.length, 0);
});

test("loud all the way through is not exciting all the way through", () => {
  const loud = analysis(600, () => ({}), () => ({ db: -8, low: 0.6 }));
  const { moments } = findMoments(loud, 0);
  assert.ok(moments.every((m) => m.confidence === "low"), "nothing more than a weak guess");
  assert.ok(moments.length <= 2);
});

test("a lone bang isn't a firefight", () => {
  const one = analysis(300, () => ({}), (t) => (within(t, 100, 100.25) ? { db: -10 } : {}), [100]);
  assert.ok(!findMoments(one, 0).moments.some((m) => m.category === "combat"));
});

test("no sound: the picture alone, and the notes say so", () => {
  const silent = analysis(300, (t) => (within(t, 60, 75) ? { camera: 0.5 } : {}), null);
  const { moments, notes } = findMoments(silent, 0);
  assert.ok(find(moments, 68));
  assert.ok(notes.some((n) => /no sound/.test(n)));
});

test("merging joins one event and keeps the stronger one's kind", () => {
  const base = { video: 0, description: "", confidence: "medium" as const, reasons: [], scores: { action: 0.5, visual: 0, unusual: 0, audio: 0.2, significance: 0.5, cinematic: 0, entertainment: 0.5 } };
  const a: GameMoment = { ...base, start: 10, end: 20, peak: 15, category: "driving", score: 0.8 };
  const b: GameMoment = { ...base, start: 20.5, end: 26, peak: 24, category: "unexpected", score: 0.6, scores: { ...base.scores, unusual: 0.9 } };
  const [m] = mergeMoments([b, a], 20);
  assert.equal(m.start, 10);
  assert.equal(m.end, 26);
  assert.equal(m.category, "driving");
  assert.equal(m.scores.unusual, 0.9);
  // Too long together: the weaker one gives way instead.
  const c: GameMoment = { ...base, start: 15, end: 40, peak: 30, category: "combat", score: 0.5 };
  const out = mergeMoments([a, c], 20);
  assert.equal(out.length, 2);
  assert.equal(out[1].start, 20);
  assert.deepEqual([out[0].start, out[0].end], [10, 20]);
});

test("the studio hands its moments to the editor as anchored highlights", async () => {
  const { carryStatuses, studioProject } = await import("../../src/lib/editor/studio.ts");
  const { migrateProject, DEFAULT_CANVAS } = await import("../../src/lib/editor/types.ts");
  const { placeHighlights } = await import("../../src/lib/editor/highlights.ts");
  const { layout } = await import("../../src/lib/editor/timeline.ts");
  const { timelineKey } = await import("../../src/lib/editor/draft.ts");
  let n = 0;
  const ids = () => `m${++n}`;
  const a = findMoments(session(), 0).moments;
  const b = findMoments(analysis(120, (t) => (within(t, 30, 45) ? { camera: 0.5 } : {})), 1).moments;
  const moments = carryStatuses([], [...a, ...b], ids);
  moments[0].status = "kept";
  moments[1].status = "rejected";
  // A new search keeps the choices.
  const again = carryStatuses(moments, [...a, ...b], ids);
  assert.deepEqual(again.map((m) => m.status), moments.map((m) => m.status));
  assert.deepEqual(again.map((m) => m.id), moments.map((m) => m.id));

  const base = migrateProject({ clips: [], overlays: [], audio: [], effects: [], canvas: DEFAULT_CANVAS });
  const { project, highlights } = studioProject(base, [{ sourceId: "s1", duration: 300 }, { sourceId: "s2", duration: 120 }], moments, 30, (p) => `${p}-${++n}`);
  assert.equal(project.clips.length, 2);
  assert.equal(highlights.items.length, moments.length - 1);
  assert.equal(highlights.items.find((h) => h.id === moments[0].id)?.status, "kept");
  assert.ok(!highlights.items.some((h) => h.id === moments[1].id));
  const second = highlights.items.find((h) => h.anchor?.sourceId === "s2");
  assert.ok(second, "a moment of the second video");
  assert.ok(second.start >= 300, "placed after the first video");
  assert.equal(second.start - 300, second.anchor!.start);
  assert.ok(second.category && second.description && second.scores);
  // The editor finds them on its own timeline unchanged.
  const lay = layout(project, 30);
  assert.equal(highlights.timelineKey, timelineKey(lay));
  assert.equal(placeHighlights(highlights, lay, timelineKey(lay)), highlights);
  const { validHighlights } = await import("../../src/lib/editor/types.ts");
  assert.ok(validHighlights(highlights));
});

test("a siren while moving fast is a chase; a siren alone is weaker", () => {
  const a = analysis(240, (t) => (within(t, 100, 130) ? { camera: 0.45 } : {}));
  a.sound!.siren = a.sound!.db.map((_, i) => (within(i * 0.25, 95, 130) ? 0.8 : within(i * 0.25, 180, 200) ? 0.8 : 0));
  const { moments } = findMoments(a, 0, { ...DEFAULT_STUDIO, profile: "open-world" });
  const chase = find(moments, 115);
  assert.ok(chase);
  assert.equal(chase.category, "chase");
  assert.match(chase.description, /siren-like/);
  assert.ok(chase.reasons.some((r) => r.signal === "siren"));
  const still = find(moments, 190);
  if (still) assert.ok(still.score < chase.score, "standing still near a siren ranks lower");
});

test("one moment can be looked at again and refitted to another length", () => {
  const a = session();
  const { moments } = findMoments(a, 0);
  const fight = find(moments, 182)!;
  const again = reanalyzeMoment(a, { ...fight, start: 175, end: 186 }, DEFAULT_STUDIO);
  assert.ok(again);
  assert.equal(again.category, "combat");
  assert.ok(Math.abs(again.peak - fight.peak) <= 3);
  assert.equal(reanalyzeMoment(analysis(60, () => ({ camera: 0, action: 0 }), () => ({ db: -45 })), fight, DEFAULT_STUDIO), null);
  const long = refitMoment(fight, "extended", a.duration);
  assert.ok(long.end - long.start >= 30 - 0.01 && long.end - long.start <= 60);
  assert.ok(long.peak >= long.start && long.peak <= long.end);
  const quick = refitMoment(long, "quick", a.duration);
  assert.ok(quick.end - quick.start <= 12 + 0.01);
  assert.ok(quick.peak >= quick.start && quick.peak <= quick.end);
  const edge = refitMoment({ ...fight, start: 0, end: 3, peak: 1 }, "standard", a.duration);
  assert.equal(edge.start, 0);
  assert.equal(edge.end, 15);
});

test("a new search in the editor keeps the studio's suggestions", async () => {
  const { buildHighlightSet } = await import("../../src/lib/editor/highlights.ts");
  const { carryStatuses, studioProject } = await import("../../src/lib/editor/studio.ts");
  const { migrateProject, DEFAULT_CANVAS } = await import("../../src/lib/editor/types.ts");
  let n = 0;
  const moments = carryStatuses([], findMoments(session(), 0).moments, () => `m${++n}`);
  const base = migrateProject({ clips: [], overlays: [], audio: [], effects: [], canvas: DEFAULT_CANVAS });
  const { highlights } = studioProject(base, [{ sourceId: "s1", duration: 300 }], moments, 30, (p) => `${p}-${++n}`);
  const next = buildHighlightSet(highlights, { items: [{ start: 5, end: 9, peak: 7, score: 0.5, confidence: "low", reasons: [], title: "x" }], notes: [] }, { timelineKey: highlights.timelineKey, inputsKey: "gameplay" }, () => `h${++n}`);
  for (const m of moments) assert.ok(next.items.some((h) => h.id === m.id), "studio suggestion kept");
});

test("measuring against hand-marked moments", async () => {
  const { evaluate } = await import("../../src/lib/editor/highlightEval.ts");
  const a = session();
  const { moments } = findMoments(a, 0);
  const marked = [
    { start: 60, end: 75, category: "driving" as const },
    { start: 117, end: 124, category: "unexpected" as const },
    { start: 179, end: 185, category: "combat" as const },
    { start: 219, end: 224, category: "explosion" as const },
    { start: 250, end: 262, category: "cinematic" as const },
    { start: 30, end: 36 }, // something a person liked that nothing measures
  ];
  const r = evaluate(moments, marked, a.duration);
  assert.equal(r.marked, 6);
  assert.equal(r.matched, 5);
  assert.deepEqual(r.misses, [marked[5]]);
  assert.ok(r.recall > 0.8 && r.recall < 0.84);
  assert.equal(r.precision, Math.round((5 / moments.length) * 1000) / 1000);
  assert.ok(r.kindRight !== null && r.kindRight >= 0.8);
  assert.ok(r.startError !== null && r.startError < 6);
  assert.ok(r.coverage !== null && r.coverage > 0.8);
  assert.equal(r.byCategory.any.found, 0);
  // Each marked moment counts once, however many suggestions touch it.
  const twice = evaluate([...moments, ...moments.map((m) => ({ ...m, score: m.score / 2 }))], marked, a.duration);
  assert.equal(twice.matched, 5);
  assert.equal(twice.falses.length, moments.length);
});

test("recognition: every prompt is embedded; readings raise, add or mark down moments", async () => {
  const r = await import("../../src/lib/editor/recognition.ts");
  const g = await import("../../src/lib/editor/gameProfiles.ts");
  const table = (await import("../../src/lib/editor/promptEmbeddings.json", { with: { type: "json" } })).default as { prompts: Record<string, string> };
  assert.deepEqual(r.missingPrompts(g.allPrompts()), [], "run scripts/build-prompt-embeddings.ts after changing prompts");
  const profile = g.gameProfile("open-world");
  // A frame that is exactly a prompt reads as that prompt's kind.
  const boom = r.readFrame(r.decode(table.prompts["a large explosion with fire and smoke"]), profile);
  assert.equal(boom.best?.kind, "explosion");
  assert.ok(boom.kinds.explosion > 0.8);
  const menu = r.readFrame(r.decode(table.prompts["a loading screen"]), profile);
  assert.ok(menu.notGameplay > 0.5);

  const kinds = (over: Partial<Record<string, number>>) => ({ driving: 0, combat: 0, explosion: 0, chase: 0, npc: 0, funny: 0, cinematic: 0, unexpected: 0, ...over });
  const fight = find(findMoments(session(), 0).moments, 182)!;
  const agree = r.applyReading(fight, { kinds: kinds({ combat: 0.8 }), notGameplay: 0, best: { prompt: "a gunfight with muzzle flashes", kind: "combat", evidence: 0.8 }, sequence: [] }, {});
  assert.ok(agree.score > fight.score || fight.score === 1);
  assert.notEqual(agree.confidence, "low");
  assert.match(agree.description, /Looks like a gunfight/);
  assert.ok(agree.reasons.some((x) => x.signal === "picture"));
  const funny = r.applyReading({ ...fight, category: "uncertain", score: 0.2, confidence: "medium" }, { kinds: kinds({ funny: 0.9 }), notGameplay: 0, best: null, sequence: [] }, {});
  assert.equal(funny.category, "funny");
  assert.equal(funny.confidence, "low", "picture-only kinds are never more than a guess");
  const off = r.applyReading({ ...fight, category: "uncertain" }, { kinds: kinds({ funny: 0.9 }), notGameplay: 0, best: null, sequence: [] }, { funny: 0 });
  assert.equal(off.category, "uncertain", "a kind turned off isn't suggested");
  const loading = r.applyReading(fight, { kinds: kinds({}), notGameplay: 0.9, best: null, sequence: [] }, {});
  assert.ok(loading.score < fight.score * 0.5 && loading.confidence === "low");
  assert.deepEqual(r.momentTimes({ ...fight, start: 10, end: 20, peak: 14 }), [12, 14, 18]);
});

test("a chase without a siren: flashing red and blue lights while driving fast", async () => {
  const a = analysis(240, (t) => (within(t, 100, 130) ? { camera: 0.45 } : {}));
  // Lights flash red then blue every quarter second from 98 s; a neon sign stays lit all along.
  a.picture.red = a.picture.times.map((t) => (within(t, 98, 130) && Math.round(t * 4) % 2 === 0 ? 0.004 : 0.0001));
  a.picture.blue = a.picture.times.map((t) => (within(t, 98, 130) && Math.round(t * 4) % 2 === 1 ? 0.004 : 0.0001));
  const { moments } = findMoments(a, 0);
  const chase = find(moments, 115)!;
  assert.equal(chase.category, "chase");
  assert.match(chase.description, /Red and blue flashing lights while moving fast/);
  assert.ok(chase.reasons.some((r) => r.signal === "lights"));
  // Steady red and blue (neon) isn't flashing.
  const neon = analysis(240, (t) => (within(t, 100, 130) ? { camera: 0.45 } : {}));
  neon.picture.red = neon.picture.times.map(() => 0.004);
  neon.picture.blue = neon.picture.times.map(() => 0.004);
  assert.notEqual(find(findMoments(neon, 0).moments, 115)?.category, "chase");
  // Driving that the picture says looks like a chase becomes one.
  const r = await import("../../src/lib/editor/recognition.ts");
  const drive = find(findMoments(session(), 0).moments, 68)!;
  const kinds = { driving: 0.5, combat: 0, explosion: 0, chase: 0.7, npc: 0, funny: 0, cinematic: 0, unexpected: 0 };
  const seen = r.applyReading(drive, { kinds, notGameplay: 0, best: null, sequence: [] }, {});
  assert.equal(seen.category, "chase");
  assert.equal(r.applyReading(drive, { kinds, notGameplay: 0, best: null, sequence: [] }, { chase: 0 }).category, "driving");
});

test("learning from choices: moments like the kept ones rise, like the rejected ones fall", async () => {
  const r = await import("../../src/lib/editor/recognition.ts");
  const unit = (i: number) => {
    const v = new Float32Array(8);
    v[i] = 1;
    return v;
  };
  const mix = (a: number, b: number, w: number) => {
    const v = new Float32Array(8);
    v[a] = w;
    v[b] = Math.sqrt(1 - w * w);
    return v;
  };
  const kept = r.centroid([unit(0), mix(0, 1, 0.95)]);
  const rejected = r.centroid([unit(3), mix(3, 4, 0.95)]);
  assert.equal(r.centroid([unit(0)]), null, "one choice isn't enough");
  const like = r.preference([mix(0, 2, 0.9)], kept, rejected, null);
  const unlike = r.preference([mix(3, 2, 0.9)], kept, rejected, null);
  assert.ok(like > 0.5 && unlike < -0.5);
  const m = find(findMoments(session(), 0).moments, 220.5)!;
  const up = r.applyPreference({ ...m, score: 0.5 }, like);
  const down = r.applyPreference({ ...m, score: 0.5 }, unlike);
  assert.ok(up.score > 0.5 && down.score < 0.5);
  assert.ok(up.score <= 0.5 * (1 + r.PREFERENCE) + 1e-9);
  assert.match(up.reasons[up.reasons.length - 1].text, /kept/);
  assert.equal(r.applyPreference({ ...m, score: 0.5 }, 0.1).score, 0.5);
});

test("merging a surprise with the chase it starts names the event a chase, unless that's a weak guess", () => {
  const base = { video: 0, description: "", reasons: [], scores: { action: 0.5, visual: 0, unusual: 0.5, audio: 0, significance: 0.5, cinematic: 0, entertainment: 0.5 } };
  const burst: GameMoment = { ...base, start: 27, end: 37, peak: 30, category: "unexpected", score: 0.83, confidence: "medium" };
  const chase: GameMoment = { ...base, start: 32, end: 45, peak: 38, category: "chase", score: 0.7, confidence: "high" };
  const [m] = mergeMoments([burst, chase], 20);
  assert.equal(m.category, "chase");
  assert.equal(m.score, 0.83);
  assert.deepEqual([m.start, m.end], [27, 45]);
  const [w] = mergeMoments([burst, { ...chase, category: "explosion", confidence: "low" }], 20);
  assert.equal(w.category, "unexpected");
});

test("cloud review: frames around each candidate, the model's verdict applied, dull ones flagged not dropped", async () => {
  const c = await import("../../src/lib/editor/cloudReview.ts");
  const m = find(findMoments(session(), 0).moments, 182)!;
  const times = c.reviewTimes({ start: 178, end: 186 }, 300);
  assert.equal(times.length, c.REVIEW_FRAMES);
  assert.equal(times[0], 174);
  assert.equal(times[times.length - 1], 190);
  assert.deepEqual(c.reviewTimes({ start: 1, end: 6 }, 8).slice(-1), [8], "inside the video");
  const many = Array.from({ length: 60 }, (_, i) => ({ ...m, score: i / 60 }));
  const picked = c.pickCandidates(many);
  assert.equal(picked.length, c.MAX_REVIEW);
  assert.equal(picked[0].score, 59 / 60);

  const good = c.applyReview(m, { id: "x", keep: true, interest: 9, kind: "combat", title: "Rooftop shootout", description: "Two cars stop and a gunfight starts.", start: 176.5, end: 189, confidence: "high", why: "Lots of action." }, 300);
  assert.equal(good.category, "combat");
  assert.match(good.description, /^Rooftop shootout: /);
  assert.deepEqual([good.start, good.end], [176.5, 189]);
  assert.ok(good.peak >= good.start && good.peak <= good.end);
  assert.ok(good.score > 0.8 && !good.dull);
  assert.match(good.reasons[0].text, /^Cloud AI: /);
  const dull = c.applyReview(m, { id: "x", keep: false, interest: 2, kind: "uncertain", title: "", description: "A loading screen.", start: 178, end: 186, confidence: "high", why: "Nothing happens." }, 300);
  assert.ok(dull.dull && dull.confidence === "low" && dull.score < 0.2);
  // A range outside the frames shown, or too short, keeps the measured one.
  const far = c.applyReview(m, { id: "x", keep: true, interest: 6, kind: "combat", title: "t", description: "d", start: 10, end: 11, confidence: "medium", why: "w" }, 300);
  assert.ok(far.start >= m.start - c.REVIEW_MARGIN - 1 - 1e-9);
  const short = c.applyReview(m, { id: "x", keep: true, interest: 6, kind: "combat", title: "t", description: "d", start: 180, end: 181, confidence: "medium", why: "w" }, 300);
  assert.deepEqual([short.start, short.end], [m.start, m.end]);
});
