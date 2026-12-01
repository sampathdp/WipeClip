/** Game profiles for the Gaming Highlights Studio: what kinds of moment a
 * type of game has, how much each matters by default, and how much footage
 * a clip of each kind keeps around the moment. Data only - the scoring is
 * gameplay.ts, the same for every profile, so a new profile is a new entry
 * here, never a new detector.
 *
 * Profiles are named by type of game, not by title. The user picks one;
 * nothing here claims to recognise which game a video is.
 *
 * `prompts` describe what each kind of moment looks like, for the image
 * recognition step (gameplay.ts, with a local image model); kinds without
 * their own use GENERIC_PROMPTS. `sounds` name the sound events that
 * support a kind, for a sound-event model that isn't built: unused today.
 */

export type MomentCategory = "driving" | "combat" | "explosion" | "chase" | "npc" | "funny" | "cinematic" | "unexpected" | "uncertain";

/** Kinds of moment the fast analysis (gameplay.ts, from motion, camera,
 * light and sound) can find. Characters and funny moments need image
 * recognition. */
export const MEASURED_CATEGORIES: MomentCategory[] = ["driving", "combat", "explosion", "chase", "cinematic", "unexpected"];

export const CATEGORY_LABELS: Record<MomentCategory, string> = {
  driving: "Driving",
  combat: "Combat",
  explosion: "Explosions",
  chase: "Chases",
  npc: "Characters",
  funny: "Funny",
  cinematic: "Cinematic",
  unexpected: "Unexpected",
  uncertain: "Other",
};

/** How much footage a clip of a kind keeps: `pre` seconds of lead-up
 * before the event starts, `post` seconds of outcome after it, and up to
 * `settle` more while the picture or sound is still busy (so a clip
 * doesn't end on the bang). */
export interface BoundaryRule {
  pre: number;
  post: number;
  settle: number;
}

export const DEFAULT_RULES: Record<MomentCategory, BoundaryRule> = {
  driving: { pre: 2, post: 1.5, settle: 2 },
  combat: { pre: 2, post: 2, settle: 3 },
  explosion: { pre: 3, post: 3, settle: 3 },
  chase: { pre: 2, post: 2, settle: 2 },
  npc: { pre: 2, post: 2.5, settle: 2 },
  funny: { pre: 3, post: 3, settle: 2 },
  cinematic: { pre: 0.5, post: 0.5, settle: 0 },
  unexpected: { pre: 3, post: 2.5, settle: 3 },
  uncertain: { pre: 2, post: 2, settle: 2 },
};

export type GameProfileId = "open-world" | "western" | "battle-royale" | "sandbox" | "racing" | "shooter" | "generic";

export interface GameProfile {
  id: GameProfileId;
  label: string;
  hint: string;
  /** Kinds shown for this profile, in order. */
  categories: MomentCategory[];
  /** Default priority per kind, 0 (off) .. 2 (high); missing = 1. */
  priorities: Partial<Record<MomentCategory, number>>;
  /** How strongly each kind's evidence counts in this kind of game (a fast
   * camera means less in a racing game, where it never stops). Missing = 1. */
  weights: Partial<Record<MomentCategory, number>>;
  /** Per-kind clip boundaries; missing = DEFAULT_RULES. */
  rules: Partial<Record<MomentCategory, BoundaryRule>>;
  /** Image recognition: what each kind looks like and what it is easily
   * confused with (scripts/build-prompt-embeddings.ts embeds them). */
  prompts: Partial<Record<MomentCategory, { positive: string[]; negative: string[] }>>;
  /** For a sound-event model (not built): sound events that support a kind. */
  sounds: Partial<Record<MomentCategory, string[]>>;
  /** Reel templates suggested for this profile (reelTemplates, later). */
  templates: string[];
}

const ALL_KINDS: MomentCategory[] = ["driving", "combat", "explosion", "chase", "npc", "funny", "cinematic", "unexpected"];

export const GAME_PROFILES: GameProfile[] = [
  {
    id: "open-world",
    label: "Open-world action and driving",
    hint: "City driving, chases, shootouts, explosions, characters on the street",
    categories: ALL_KINDS,
    priorities: { driving: 1.5, combat: 1.5, explosion: 1.5, chase: 1.5, unexpected: 1.5 },
    weights: {},
    rules: {},
    prompts: {
      driving: {
        positive: ["a car driving fast through a city street", "a car drifting around a corner", "a car jumping off a ramp", "a car crashing into traffic"],
        negative: ["a car parked on the street", "a menu screen", "a loading screen"],
      },
      combat: {
        positive: ["a shootout in the street", "a character aiming a gun", "muzzle flashes in a gunfight"],
        negative: ["a character walking calmly", "a weapon shop menu"],
      },
      explosion: { positive: ["a large explosion with fire and smoke", "a car exploding"], negative: ["a sunset sky", "street lights at night"] },
      chase: { positive: ["police cars chasing a car", "a helicopter following a car"], negative: ["normal traffic"] },
      npc: { positive: ["a crowd of people reacting", "a person falling over in the street"], negative: ["an empty street", "people walking normally"] },
      funny: { positive: ["a character ragdolling through the air", "a car flipping over in a strange way"], negative: ["a cutscene", "a map screen"] },
      cinematic: { positive: ["a city skyline at sunset", "a beach at golden hour", "neon city lights at night", "a scenic coastal road"], negative: ["a dark tunnel", "a menu screen"] },
      unexpected: { positive: ["a sudden crash", "a chain reaction of crashes"], negative: ["normal driving"] },
    },
    sounds: { driving: ["engine", "skidding", "tire squeal"], combat: ["gunshot", "machine gun"], explosion: ["explosion"], chase: ["siren", "helicopter"], unexpected: ["crash", "glass breaking"] },
    templates: ["crazy-driving", "best-shootouts", "funny-characters", "chase", "cinematic", "unexpected", "best-moments"],
  },
  {
    id: "western",
    label: "Open-world western",
    hint: "Riding, gunfights, wildlife, landscapes",
    categories: ["driving", "combat", "explosion", "npc", "funny", "cinematic", "unexpected"],
    priorities: { cinematic: 1.5, combat: 1.5 },
    weights: {},
    rules: { cinematic: { pre: 1, post: 1, settle: 0 } },
    prompts: {
      driving: { positive: ["a horse galloping across a field", "a horse-drawn wagon racing"], negative: ["a horse standing still"] },
      combat: { positive: ["a gunfight in a western town", "a duel with revolvers"], negative: ["a character walking in town"] },
      cinematic: { positive: ["mountains at sunrise", "a misty forest", "a river in a valley"], negative: ["a dark interior"] },
    },
    sounds: { driving: ["horse", "gallop"], combat: ["gunshot"], explosion: ["explosion"] },
    templates: ["best-shootouts", "cinematic", "best-moments"],
  },
  {
    id: "battle-royale",
    label: "Battle royale",
    hint: "Fights, eliminations, building, close calls",
    categories: ["combat", "explosion", "funny", "unexpected", "cinematic"],
    priorities: { combat: 2, cinematic: 0.5 },
    weights: { driving: 0.5 },
    rules: { combat: { pre: 3, post: 2, settle: 3 } },
    prompts: { combat: { positive: ["a player shooting at an opponent", "a close-range fight"], negative: ["a lobby screen", "a character skin menu"] } },
    sounds: { combat: ["gunshot", "machine gun"], explosion: ["explosion"] },
    templates: ["best-shootouts", "funny-characters", "best-moments"],
  },
  {
    id: "sandbox",
    label: "Sandbox and building",
    hint: "Builds, discoveries, mishaps, scenery",
    categories: ["explosion", "funny", "unexpected", "cinematic", "combat"],
    priorities: { cinematic: 1.5, unexpected: 1.5, combat: 0.5 },
    weights: { driving: 0.3 },
    rules: { cinematic: { pre: 1, post: 1.5, settle: 0 } },
    prompts: { cinematic: { positive: ["a large building in a block world", "a sunset over a blocky landscape"], negative: ["an inventory screen"] } },
    sounds: { explosion: ["explosion"] },
    templates: ["unexpected", "cinematic", "best-moments"],
  },
  {
    id: "racing",
    label: "Racing",
    hint: "Overtakes, crashes, near misses, jumps",
    categories: ["driving", "unexpected", "cinematic"],
    priorities: { driving: 2, unexpected: 1.5 },
    // The camera is fast all the time; only the fastest stretches count.
    weights: { driving: 0.8 },
    rules: { driving: { pre: 3, post: 2, settle: 2 } },
    prompts: { driving: { positive: ["a race car overtaking another", "cars crashing on a race track"], negative: ["a garage menu", "a replay screen"] } },
    sounds: { driving: ["engine", "skidding"], unexpected: ["crash"] },
    templates: ["crazy-driving", "unexpected", "best-moments"],
  },
  {
    id: "shooter",
    label: "First-person shooter",
    hint: "Firefights, multi-eliminations, explosions",
    categories: ["combat", "explosion", "unexpected", "cinematic"],
    priorities: { combat: 2, explosion: 1.5, cinematic: 0.5 },
    weights: { driving: 0.3 },
    rules: { combat: { pre: 2.5, post: 2, settle: 3 } },
    prompts: { combat: { positive: ["first-person view aiming a rifle at an enemy", "a firefight in a corridor"], negative: ["a loadout menu", "a scoreboard"] } },
    sounds: { combat: ["gunshot", "machine gun"], explosion: ["explosion", "grenade"] },
    templates: ["best-shootouts", "best-moments"],
  },
  {
    id: "generic",
    label: "Other games",
    hint: "Any game: the busiest, loudest and most surprising moments",
    categories: ["driving", "combat", "explosion", "cinematic", "unexpected"],
    priorities: {},
    weights: {},
    rules: {},
    prompts: {},
    sounds: {},
    templates: ["best-moments"],
  },
];

export function gameProfile(id: GameProfileId | string | undefined): GameProfile {
  return GAME_PROFILES.find((p) => p.id === id) ?? GAME_PROFILES.find((p) => p.id === "generic")!;
}

export function ruleFor(profile: GameProfile, c: MomentCategory): BoundaryRule {
  return profile.rules[c] ?? DEFAULT_RULES[c];
}

/** Priorities the user starts with for a profile: its defaults, 1 for the
 * rest of its kinds. */
export function defaultPriorities(profile: GameProfile): Partial<Record<MomentCategory, number>> {
  const out: Partial<Record<MomentCategory, number>> = {};
  for (const c of profile.categories) out[c] = profile.priorities[c] ?? 1;
  return out;
}

/** What each kind of moment looks like in any game, for the image
 * recognition step (gameplay.ts recognition): used where a profile has no
 * prompts of its own for a kind. Each prompt is embedded with the prefix
 * PROMPT_PREFIX by scripts/build-prompt-embeddings.ts. */
export const GENERIC_PROMPTS: Record<Exclude<MomentCategory, "uncertain">, { positive: string[]; negative: string[] }> = {
  driving: {
    positive: ["a car driving fast on a road", "a car drifting around a corner", "a car jumping through the air", "a motorbike racing through traffic"],
    negative: ["a parked car", "a character walking on a sidewalk"],
  },
  combat: {
    positive: ["a character shooting a gun", "a gunfight with muzzle flashes", "a character aiming a weapon at enemies", "a close-range fight"],
    negative: ["a character standing still", "a peaceful street"],
  },
  explosion: {
    positive: ["a large explosion with fire and smoke", "a vehicle exploding into flames", "a fireball in the sky"],
    negative: ["a sunset sky", "orange street lights at night"],
  },
  chase: {
    positive: ["police cars chasing a car", "a helicopter following a car from above", "several cars racing after another car"],
    negative: ["cars waiting at a traffic light", "light traffic on a highway"],
  },
  npc: {
    positive: ["a crowd of people running away", "a person falling over in the street", "two characters arguing", "a person reacting with surprise"],
    negative: ["an empty street", "people walking normally on a sidewalk"],
  },
  funny: {
    positive: ["a character flying through the air in a strange pose", "a car flipped upside down on its roof", "a character stuck in a strange place", "a silly accident"],
    negative: ["a calm cutscene", "a character walking normally"],
  },
  cinematic: {
    positive: ["a scenic landscape at sunset", "a city skyline at night with lights", "mountains and a lake on a clear day", "a beach at golden hour", "a beautiful wide view"],
    negative: ["a dark tunnel", "a close-up of a wall"],
  },
  unexpected: {
    positive: ["a sudden crash", "a chain reaction of crashes", "a surprising accident"],
    negative: ["normal driving", "a quiet moment"],
  },
};

/** Screens that aren't gameplay: a moment that looks like one of these is
 * marked down. */
export const NOT_GAMEPLAY = ["a game menu screen", "a loading screen", "a map screen", "an inventory screen", "a pause menu with text", "a black screen"];

/** Ordinary gameplay: a frame must look more like a kind's prompts than
 * like these for any evidence (most frames have cars and people in them, so
 * "a car exploding" beats unrelated prompts on nearly every frame). */
export const NEUTRAL_PROMPTS = [
  "a car driving on a road",
  "a parked car on a street",
  "a person walking on a sidewalk",
  "a person standing in a room",
  "a city street with buildings",
  "a character standing outdoors",
  "a person sitting in a car",
  "a house and a yard",
  "the inside of a shop",
  "a person's face on a webcam in the corner",
];

export const PROMPT_PREFIX = "a video game screenshot of ";

/** A profile's prompts for a kind, else the generic ones. */
export function promptsFor(profile: GameProfile, c: Exclude<MomentCategory, "uncertain">): { positive: string[]; negative: string[] } {
  return profile.prompts[c] ?? GENERIC_PROMPTS[c];
}

/** Every prompt any profile can use, for the embedding table. */
export function allPrompts(): string[] {
  const out = new Set<string>([...NOT_GAMEPLAY, ...NEUTRAL_PROMPTS]);
  for (const g of Object.values(GENERIC_PROMPTS)) [...g.positive, ...g.negative].forEach((p) => out.add(p));
  for (const p of GAME_PROFILES) for (const g of Object.values(p.prompts)) if (g) [...g.positive, ...g.negative].forEach((x) => out.add(x));
  return [...out];
}

/** Clip length presets (seconds); defaults, not limits - every clip can be
 * trimmed by hand afterwards. */
export type DurationPreset = "quick" | "short" | "standard" | "extended";

export const DURATION_PRESETS: Record<DurationPreset, { label: string; min: number; max: number }> = {
  quick: { label: "Quick highlight (5-12 s)", min: 5, max: 12 },
  short: { label: "Short clip (10-20 s)", min: 10, max: 20 },
  standard: { label: "Standard vertical video (15-30 s)", min: 15, max: 30 },
  extended: { label: "Extended highlight (30-60 s)", min: 30, max: 60 },
};
