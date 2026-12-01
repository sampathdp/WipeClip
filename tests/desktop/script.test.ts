// Run with: npm run desktop:test:js
// Voiceover scripts: lines, their status and where they're said (src/lib/editor/script.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { estimateSeconds, lineStatus, pendingLines, placeLines, sayAt, splitScript } from "../../src/lib/editor/script.ts";
import { migrateProject, type AudioClip, type VoiceScript } from "../../src/lib/editor/types.ts";

const clip = (id: string, start: number, duration: number): AudioClip => ({
  id,
  sourceId: `s-${id}`,
  label: id,
  start,
  offset: 0,
  duration,
  volume: 1,
  fadeIn: 0,
  fadeOut: 0,
  muted: false,
});

test("splitScript: one line per line break, blank lines and extra spaces dropped", () => {
  assert.deepEqual(splitScript("Hello  there.\n\n  Second line \r\nThird"), ["Hello there.", "Second line", "Third"]);
  assert.deepEqual(splitScript("   \n\n"), []);
});

test("estimateSeconds grows with words and has a floor", () => {
  assert.equal(estimateSeconds(""), 0.8);
  assert.ok(estimateSeconds("one two three four five six seven eight nine ten") > estimateSeconds("one two"));
});

test("placeLines puts lines one after another from the start time", () => {
  let n = 0;
  const lines = placeLines(["one two", "three four five"], 10, () => `l${++n}`);
  assert.deepEqual(
    lines.map((l) => l.id),
    ["l1", "l2"]
  );
  assert.equal(lines[0].at, 10);
  assert.ok(lines[1].at > 10 + estimateSeconds("one two"));
});

test("lineStatus: new until said, changed after an edit, new again if its clip is deleted", () => {
  const audio = [clip("a1", 2, 3)];
  assert.equal(lineStatus({ id: "l", text: "Hi", at: 2 }, audio), "new");
  assert.equal(lineStatus({ id: "l", text: "Hi", at: 2, audioId: "a1", said: "Hi" }, audio), "voiced");
  assert.equal(lineStatus({ id: "l", text: "Hi there", at: 2, audioId: "a1", said: "Hi" }, audio), "changed");
  assert.equal(lineStatus({ id: "l", text: "Hi", at: 2, audioId: "gone", said: "Hi" }, audio), "new");
});

test("pendingLines skips voiced and empty lines", () => {
  const audio = [clip("a1", 0, 2)];
  const script: VoiceScript = {
    voice: "video",
    language: "en",
    lines: [
      { id: "1", text: "Done", at: 0, audioId: "a1", said: "Done" },
      { id: "2", text: "   ", at: 3 },
      { id: "3", text: "To say", at: 5 },
    ],
  };
  assert.deepEqual(
    pendingLines(script, audio).map((l) => l.id),
    ["3"]
  );
});

test("sayAt never starts a line over the end of the said line before it", () => {
  const audio = [clip("a1", 0, 6)];
  const script: VoiceScript = {
    voice: "video",
    language: "en",
    lines: [
      { id: "1", text: "Long first line", at: 0, audioId: "a1", said: "Long first line" },
      { id: "2", text: "Next", at: 3 },
      { id: "3", text: "Later", at: 20 },
    ],
  };
  assert.ok(sayAt(script, audio, "2") >= 6);
  assert.equal(sayAt(script, audio, "3"), 20);
});

test("migrateProject keeps a well-formed script and drops a broken one", () => {
  const script: VoiceScript = { voice: "video", language: "fr", lines: [{ id: "1", text: "Bonjour", at: 1 }] };
  assert.deepEqual(migrateProject({ script }).script, script);
  assert.equal(migrateProject({ script: { voice: "video", lines: "nope" } }).script, undefined);
});
