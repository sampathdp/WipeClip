// Embeds every game-profile prompt (src/lib/editor/gameProfiles.ts
// allPrompts) with SigLIP's text encoder, for the Gaming Highlights Studio's
// image recognition (src/lib/editor/recognition.ts). Run again after
// changing any prompt; a test fails while one is missing.
//
//   node --experimental-strip-types --no-warnings scripts/build-prompt-embeddings.ts [--check-image FRAME.png]
//
// Model: google/siglip-base-patch16-224 (Apache-2.0), the ONNX export at
// Xenova/siglip-base-patch16-224, pinned to REVISION. The engine runs the
// same export's vision encoder (backend/app/pipeline/recognize.py); only the
// text side runs here, once, at build time - the app ships the table.
// --check-image prints the image embedding of a frame from the same
// export, to check the engine's preprocessing against it.
import { writeFileSync } from "node:fs";
import path from "node:path";
import { AutoProcessor, AutoTokenizer, RawImage, SiglipTextModel, SiglipVisionModel, env } from "@huggingface/transformers";
import { PROMPT_PREFIX, allPrompts } from "../src/lib/editor/gameProfiles.ts";

const MODEL = "Xenova/siglip-base-patch16-224";
const REVISION = "4649052661e53c7000355844105f8a1792088239";
const OUT = path.join(import.meta.dirname, "..", "src", "lib", "editor", "promptEmbeddings.json");

if (process.env.WIPECLIP_HF_CACHE) env.cacheDir = process.env.WIPECLIP_HF_CACHE;

function normalize(v: Float32Array): Float32Array {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  return v.map((x) => x / n);
}

/** Normalized vector as int8 (x127), base64: about 1 KB a prompt. */
function pack(v: Float32Array): string {
  const q = Int8Array.from(v, (x) => Math.max(-127, Math.min(127, Math.round(x * 127))));
  return Buffer.from(q.buffer).toString("base64");
}

const args = process.argv.slice(2);
const image = args.includes("--check-image") ? args[args.indexOf("--check-image") + 1] : null;

if (image) {
  const processor = await AutoProcessor.from_pretrained(MODEL, { revision: REVISION });
  const vision = await SiglipVisionModel.from_pretrained(MODEL, { revision: REVISION, dtype: "q8" });
  const inputs = await processor(await RawImage.read(image));
  const { pooler_output } = await vision(inputs);
  console.log(JSON.stringify(Array.from(normalize(pooler_output.data as Float32Array)).map((x) => Math.round(x * 1e5) / 1e5)));
} else {
  const prompts = allPrompts();
  const tokenizer = await AutoTokenizer.from_pretrained(MODEL, { revision: REVISION });
  const text = await SiglipTextModel.from_pretrained(MODEL, { revision: REVISION, dtype: "fp32" });
  const table: Record<string, string> = {};
  for (let i = 0; i < prompts.length; i += 16) {
    const batch = prompts.slice(i, i + 16);
    // SigLIP was trained on text padded to 64 tokens.
    const inputs = tokenizer(
      batch.map((p) => PROMPT_PREFIX + p),
      { padding: "max_length", max_length: 64, truncation: true }
    );
    const { pooler_output } = await text(inputs);
    const [n, dim] = pooler_output.dims as [number, number];
    for (let k = 0; k < n; k++) table[batch[k]] = pack(normalize((pooler_output.data as Float32Array).slice(k * dim, (k + 1) * dim)));
  }
  const dim = Buffer.from(table[prompts[0]], "base64").length;
  writeFileSync(OUT, JSON.stringify({ model: MODEL, revision: REVISION, prefix: PROMPT_PREFIX, dim, prompts: table }, null, 0) + "\n");
  console.log(`${prompts.length} prompts, ${dim} dimensions -> ${path.relative(process.cwd(), OUT)}`);
}
