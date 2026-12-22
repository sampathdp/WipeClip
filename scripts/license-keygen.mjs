// Makes the Ed25519 key pair for desktop licences. Run once, by hand:
//
//   node scripts/license-keygen.mjs
//
// - The PRIVATE key goes only into the website's server environment as
//   LICENSE_SIGNING_KEY (Vercel > Settings > Environment Variables). It is
//   printed once and never written to a file here. Never commit it, never
//   put it in the desktop app, the engine, a build secret that ships, or chat.
// - The PUBLIC key goes into src-tauri/license-public-key.txt (committed;
//   the desktop app and its engine embed it). It is written there only with
//   --write-public, and refused over a different existing key unless --force
//   (replacing it makes every licence issued under the old key invalid).
//
// Losing the private key means issuing a new pair and shipping a release with
// the new public key; licences from the old pair stop working at that point.
import { generateKeyPairSync } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const target = fileURLToPath(new URL("../src-tauri/license-public-key.txt", import.meta.url));
const args = new Set(process.argv.slice(2));

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pub = publicKey.export({ format: "jwk" }).x;
const pem = privateKey.export({ format: "pem", type: "pkcs8" }).toString().trim();

if (args.has("--write-public")) {
  const existing = existsSync(target) ? readFileSync(target, "utf8").replace(/^#.*$/gm, "").trim() : "";
  if (existing && !args.has("--force")) {
    console.error(`${target} already holds a public key. Re-run with --force to replace it (this invalidates every licence signed by the old key).`);
    process.exit(1);
  }
  writeFileSync(target, `${pub}\n`);
  console.log(`Public key written to ${target}`);
}

console.log("Public key (embedded in the app):");
console.log(pub);
console.log("\nPrivate key - set as LICENSE_SIGNING_KEY on the website server only, then discard this output:");
console.log(pem.replace(/\n/g, "\\n"));
