// Run with: npm run desktop:test:js
// English words in Indic-script captions written back in English (src/lib/editor/englishWords.ts).
import assert from "node:assert/strict";
import { test } from "node:test";
import { englishFor, heardFor, keepEnglish, romanize, spelledSound } from "../../src/lib/editor/englishWords.ts";

test("romanizes Sinhala, Devanagari and Tamil", () => {
  assert.equal(romanize("ෆෝන්")?.text, "foon");
  assert.equal(romanize("ස්ක්‍රීන්")?.text, "skriin");
  assert.equal(romanize("ලින්ක්")?.loanLike, true);
  assert.equal(romanize("मीटिंग")?.clipped, "miiting");
  assert.equal(romanize("फ़ोन")?.text, "foona");
  assert.equal(romanize("ஃபோன்")?.text, "foon");
  assert.equal(romanize("video"), null);
  assert.equal(romanize("ෆෝන්phone"), null);
});

test("finds English loanwords spelled in the language's script", () => {
  const cases: [string, string][] = [
    // Sinhala (the first three from the Sinhala model on English speech)
    ["ෆෝන්", "phone"],
    ["ලින්ක්", "link"],
    ["ස්ක්‍රීන්", "screen"],
    ["වීඩියෝ", "video"],
    ["කොම්පියුටර්", "computer"],
    ["ඩවුන්ලෝඩ්", "download"],
    ["ක්ලික්", "click"],
    ["අප්ලෝඩ්", "upload"],
    ["මැසේජ්", "message"],
    ["කැප්ෂන්", "caption"],
    ["ෂෙයාර්", "share"],
    ["ඔන්ලයින්", "online"],
    ["සෙටින්ග්ස්", "settings"],
    ["ඇප්", "app"],
    ["බස්", "bus"],
    ["ටයිම්", "time"],
    ["ෆිල්ම්", "film"],
    ["ස්ටාර්ට්", "start"],
    ["මීටින්", "meeting"],
    // Hindi
    ["वीडियो", "video"],
    ["फ़ोन", "phone"],
    ["कंप्यूटर", "computer"],
    ["डाउनलोड", "download"],
    ["मीटिंग", "meeting"],
    ["लैपटॉप", "laptop"],
    // Tamil
    ["வீடியோ", "video"],
    ["ஃபோன்", "phone"],
    ["லிங்க்", "link"],
    ["டவுன்லோட்", "download"],
    ["கம்ப்யூட்டர்", "computer"],
    // Kannada, Telugu
    ["ವೀಡಿಯೋ", "video"],
    ["వీడియో", "video"],
  ];
  for (const [word, en] of cases) assert.equal(englishFor(word), en, word);
});

test("leaves native words alone", () => {
  const native = [
    // Sinhala
    "මම", "ඔයා", "අපි", "එයා", "මේ", "ඒ", "කොහොමද", "හොඳයි", "නැහැ", "ඔව්", "දැන්", "ගිහින්", "කරන්න", "බලන්න",
    "යන්න", "එන්න", "තියෙනවා", "කියලා", "වගේ", "නම්", "එක", "එකක්", "ගැන", "සමග", "විතරයි", "හරි", "ලොකු",
    "පොඩි", "වැඩ", "ගෙදර", "කෑම", "වතුර", "දවස", "අද", "හෙට", "ඊයේ", "රට", "මිනිස්සු", "පාර", "බත්", "මට",
    "වෙලා", "දෙන්න", "පුළුවන්", "ලස්සන", "සල්ලි", "කඩේ", "එක්", "හිත්", "ගත්", "කන්", "ටිකක්", "මීටර්", "දා",
    "මෙහෙම", "වලින්", "ඕක", "අම්මා", "තාත්තා", "යාළුවා", "පොත", "ඉස්කෝලේ", "කාලය", "හොඳ", "නරක", "ලෝකය",
    // Hindi
    "कर", "बस", "पास", "सर", "मन", "काम", "नाम", "हम", "तुम", "है", "और", "लेकिन", "क्या", "यह", "वह", "बात",
    "समय", "लोग", "दिन", "पानी", "बहुत", "अच्छा", "मैं", "में", "को", "से", "पर", "था", "भी", "घर", "देखो",
    // Tamil
    "நான்", "நீ", "அவன்", "இது", "அது", "என்ன", "இல்லை", "ஆமாம்", "வா", "போ", "பார்", "சொல்", "நல்ல", "வீடு",
    "எனக்கு", "வேலை", "பணம்", "நேரம்", "இப்போ", "கடை", "படம்",
  ];
  for (const word of native) assert.equal(englishFor(word), null, word);
});

test("keepEnglish keeps punctuation, Latin words and the hint", () => {
  const w = (text: string) => ({ start: 0, end: 1, text });
  const out = keepEnglish([w("ෆෝන්,"), w("එක"), w("share"), w("“ලින්ක්”"), w("රුවන්")], "Ruwan, Kandy").map((x) => x.text);
  assert.deepEqual(out, ["phone,", "එක", "share", "“link”", "Ruwan"]);
});

test("keepEnglish writes a Sinhala loanword with an ending joined on in English", () => {
  const w = (text: string) => ({ start: 0, end: 1, text });
  const out = keepEnglish([w("වීඩියෝවක්"), w("වීඩියෝව"), w("ෆෝන්එකේ"), w("ලින්ක්එක."), w("කොම්පියුටර්එකට")]).map((x) => x.text);
  assert.deepEqual(out, ["video එකක්", "video", "phone එකේ", "link එක.", "computer එකට"]);
  // From a real code-mixed voice note (the Sinhala model's own spelling).
  const note = keepEnglish(["වෙබ්", "නිව්සිලන්වල", "ආයුරේදික්", "සෙන්ටර්", "කොන්සෙප්ට්", "ඩිජිටල්", "මාකටින්"].map(w)).map((x) => x.text);
  assert.deepEqual(note, ["web", "New Zealand වල", "ayurvedic", "center", "concept", "digital", "marketing"]);
  // Native words ending the same way stay as they are.
  const native = ["ගෙවල්", "කාලවල", "පොත්වල", "ගම්වල", "දෙව", "ජීවිතේ", "අම්මාව", "ගෙදරට", "කාලෙක", "පාරේ", "ඒකට", "එකක්", "හිතට", "වැඩේ", "ළමයාව", "පොතක්", "රටේ", "නංගිව"];
  assert.deepEqual(keepEnglish(native.map(w)).map((x) => x.text), native);
});

test("keepEnglish spells English words the general model heard at the same moment", () => {
  // From a 77 s code-mixed Sinhala phone video: the Sinhala model's words,
  // and what the general model heard as English at those times.
  const si = [
    { start: 36.35, end: 36.99, text: "බැලුවොත්" },
    { start: 37.0, end: 37.84, text: "බ්‍රෑන්ඩ්ස්" },
    { start: 37.84, end: 38.4, text: "සෙක්ෂන්" },
    { start: 44.81, end: 45.15, text: "වගේම" },
    { start: 45.37, end: 46.13, text: "කැටගරිස්වල" },
    { start: 68.59, end: 69.13, text: "ඔයාගේ" },
  ];
  const heard = [
    { start: 36.5, end: 36.9, text: "the", p: 0.84 },
    { start: 36.9, end: 37.5, text: "Brands", p: 0.55 },
    { start: 37.5, end: 38.3, text: "section,", p: 0.88 },
    { start: 44.79, end: 44.89, text: "have", p: 0.6 },
    { start: 45.43, end: 45.95, text: "categories.", p: 0.58 },
    { start: 68.6, end: 69.0, text: "business,", p: 0.83 },
  ];
  const out = keepEnglish(si, "", heard).map((x) => x.text);
  assert.deepEqual(out, ["බැලුවොත්", "Brands", "section", "වගේම", "categories වල", "ඔයාගේ"]);
  // Not without the heard words, and not from a word the model was unsure of.
  assert.deepEqual(keepEnglish(si).map((x) => x.text), si.map((x) => x.text));
  const unsure = heard.map((h) => ({ ...h, p: 0.3 }));
  assert.deepEqual(keepEnglish(si, "", unsure).map((x) => x.text), si.map((x) => x.text));
});

test("a heard word is used only for a word said at that moment", () => {
  const w = { start: 10, end: 10.8, text: "සෙක්ෂන්" };
  assert.equal(keepEnglish([w], "", [{ start: 20, end: 20.5, text: "section", p: 0.9 }])[0].text, "සෙක්ෂන්");
  assert.equal(keepEnglish([w], "", [{ start: 10.9, end: 11.4, text: "section", p: 0.9 }])[0].text, "section");
});

test("heardFor matches a stem and a voicing swap, not a translation", () => {
  const forms = (t: string) => [{ word: t, key: spelledSound(t) }, ...(t.endsWith("ed") ? [{ word: t.slice(0, -2), key: spelledSound(t.slice(0, -2)) }] : [])];
  assert.equal(heardFor("ප්‍රසින්ඩ්", forms("presented")), "present");
  assert.equal(spelledSound("categories"), "kategoris");
  assert.equal(spelledSound("section"), "seksan");
  // Native words beside the English the general model translated them to.
  const pairs: [string, string][] = [["පුළුවන්", "can"], ["ගොඩක්", "good"], ["කරන්න", "can"], ["තියෙනවා", "have"], ["අපි", "we"], ["දේවල්", "details"], ["ලේසියෙන්", "easily"], ["වගේ", "website"]];
  for (const [si, en] of pairs) assert.equal(heardFor(si, forms(en)), null, `${si} / ${en}`);
});
