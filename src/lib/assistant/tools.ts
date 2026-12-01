/** The editing assistant's tools: what Claude may ask the editor to do.
 * Plain JSON Schema (strict: every property required, optional ones
 * nullable), shared by the server route (src/app/api/assistant/route.ts,
 * which sends them to the model) and the editor, which runs them on the
 * user's project (src/lib/assistant/edits.ts, useAssistant.tsx).
 * Keep the order stable: tools are part of the cached prompt prefix. */

export const LOOK_FILTERS = ["original", "cinematic", "warm", "cool", "vintage", "bw", "vibrant", "dramatic", "soft", "fade"] as const;
export const ASSISTANT_TRANSITIONS = ["fade", "crossfade", "dipblack", "dipwhite", "slideleft", "slideright", "zoom", "blur", "wipeleft", "wiperight", "circleopen", "smoothleft"] as const;
export const ASSISTANT_ASPECTS = ["original", "16:9", "9:16", "1:1", "4:5", "4:3"] as const;
export const ASSISTANT_MUSIC = ["upbeat", "corporate", "chill", "hiphop", "cinematic", "ambient"] as const;

type Schema = Record<string, unknown>;
const obj = (properties: Record<string, Schema>): Schema => ({
  type: "object",
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
const num = (description: string): Schema => ({ type: "number", description });
const numOrNull = (description: string): Schema => ({ type: ["number", "null"], description });
const str = (description: string): Schema => ({ type: "string", description });
const oneOf = (values: readonly (string | number)[], description: string): Schema => ({ enum: [...values], description });

export interface AssistantToolDef {
  name: string;
  description: string;
  input_schema: Schema;
}

export const ASSISTANT_TOOLS: AssistantToolDef[] = [
  {
    name: "get_transcript",
    description:
      "The spoken words of the edit with their timeline times, for finding what is said where. Needs a transcript (call transcribe first if the project summary says there is none or it is out of date). Optionally limited to a range.",
    input_schema: obj({ from: numOrNull("Timeline seconds to start at, or null for the beginning."), to: numOrNull("Timeline seconds to stop at, or null for the end.") }),
  },
  {
    name: "search_footage",
    description:
      "Finds the moments of the edit that show something (visual search over the frames, on the user's computer). Returns timeline ranges, best first, with how clear each match is. Write the query as a short English description of what can be seen, e.g. 'a dog running on a beach'.",
    input_schema: obj({ query: str("Short English description of what is visible.") }),
  },
  {
    name: "cut_ranges",
    description: "Removes ranges of the timeline (everything after moves up). Times are timeline seconds from the project summary, the transcript or search results.",
    input_schema: obj({
      ranges: { type: "array", items: obj({ start: num("Timeline seconds."), end: num("Timeline seconds.") }), description: "Ranges to remove." },
    }),
  },
  {
    name: "remove_pauses",
    description: "Removes silent pauses between spoken words that are longer than a threshold, keeping a short natural gap. Needs a current transcript.",
    input_schema: obj({ longer_than: num("Pauses longer than this many seconds are shortened, 0.3 to 3. 0.7 is a natural default.") }),
  },
  {
    name: "remove_filler_words",
    description: "Removes filler sounds (um, uh, erm, hmm) from the speech. Needs a current transcript.",
    input_schema: obj({}),
  },
  {
    name: "transcribe",
    description: "Transcribes the speech of the edit on the user's device so it can be read and cut by words. Takes a while on long videos.",
    input_schema: obj({}),
  },
  {
    name: "add_captions",
    description: "Adds automatic captions of the speech, in the style chosen in the Captions panel (replaces earlier automatic captions).",
    input_schema: obj({}),
  },
  {
    name: "add_text",
    description: "Adds a text layer (a title, a label, a call to action).",
    input_schema: obj({
      text: str("The words to show. Keep it short."),
      start: num("Timeline seconds it appears."),
      end: num("Timeline seconds it disappears."),
      position: oneOf(["top", "middle", "bottom"], "Where on the frame."),
      size: oneOf(["small", "medium", "large"], "Text size."),
    }),
  },
  {
    name: "set_aspect",
    description: "Sets the canvas shape: 16:9 landscape, 9:16 vertical, 1:1 square, 4:5 portrait, 4:3, or the original video's.",
    input_schema: obj({ aspect: oneOf(ASSISTANT_ASPECTS, "Canvas shape.") }),
  },
  {
    name: "apply_look",
    description: "Applies a color filter to every clip of the main track.",
    input_schema: obj({ filter: oneOf(LOOK_FILTERS, "The filter ('original' removes it)."), intensity: num("Strength 0 to 100.") }),
  },
  {
    name: "add_transitions",
    description: "Puts the same transition between every two clips of the main track ('none' removes them).",
    input_schema: obj({ type: oneOf(["none", ...ASSISTANT_TRANSITIONS], "Transition type."), duration: num("Seconds, 0.2 to 2.") }),
  },
  {
    name: "set_speed",
    description: "Sets the playback speed of one main-track clip, or of all of them.",
    input_schema: obj({ clip: numOrNull("The clip's number in the project summary (1 = first), or null for every clip."), speed: num("0.1 to 10; 1 is normal.") }),
  },
  {
    name: "make_music",
    description: "Makes background music on the user's device in a style, exactly as long as the edit, with its beats marked, and adds it as an audio track.",
    input_schema: obj({ style: oneOf(ASSISTANT_MUSIC, "upbeat, corporate (bright and clean), chill (lo-fi), hiphop, cinematic or ambient.") }),
  },
  {
    name: "cut_to_beat",
    description: "Lengthens or shortens clips slightly so every cut lands on the beat of the music track (the first track with marked beats).",
    input_schema: obj({ every: oneOf([1, 2, 4], "Cut on every beat (1), every second beat (2) or every bar (4).") }),
  },
  {
    name: "switch_cameras_by_speaker",
    description: "Multicam projects: cuts between the cameras to show whoever is speaking, from each camera's own microphone.",
    input_schema: obj({ wide_main: { type: "boolean", description: "The main camera is a wide shot, shown when people talk over each other or nobody speaks." } }),
  },
  {
    name: "add_marker",
    description: "Drops a labelled marker on the timeline, e.g. to point the user at a moment.",
    input_schema: obj({ time: num("Timeline seconds."), label: str("Short label.") }),
  },
  {
    name: "seek",
    description: "Moves the playhead, to show the user a moment.",
    input_schema: obj({ time: num("Timeline seconds.") }),
  },
  {
    name: "remember",
    description:
      "Saves a lasting preference about how this user likes their videos edited, used in all their future requests. Only for things meant to last ('always', 'never', 'I prefer', 'from now on', or a correction of how you work), not one-off instructions. Write it short, general and in the third person, e.g. 'Prefers captions in yellow at the bottom'.",
    input_schema: obj({ fact: str("The preference, one short sentence.") }),
  },
  {
    name: "forget",
    description: "Deletes a saved preference by its id (shown in the profile), when the user asks you to forget it or it no longer applies.",
    input_schema: obj({ fact_id: str("The preference's id, e.g. f3.") }),
  },
];

export const ASSISTANT_TOOL_NAMES = ASSISTANT_TOOLS.map((t) => t.name);
