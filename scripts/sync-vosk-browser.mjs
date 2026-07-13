// scripts/sync-vosk-browser.mjs
//
// Downloads vosk-browser@<VERSION> from the npm registry, copies the
// pre-built UMD bundle from package/dist/vosk.js into
// public/api/v1/vosk.js, computes its SHA-256, and writes a small
// sidecar file (scripts/.vosk-browser.json) so write-manifest.mjs can
// pick the version/hash up.

import { createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extract } from "tar";

const VERSION = process.env.VOSK_BROWSER_VERSION ?? "0.0.8";
const NPM_TARBALL = `https://registry.npmjs.org/vosk-browser/-/vosk-browser-${VERSION}.tgz`;
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const TMP_DIR = resolve(ROOT, ".tmp");
const OUT_FILE = resolve(ROOT, "public/api/v1/vosk.js");
const SIDECAR = resolve(ROOT, "scripts/.vosk-browser.json");

function log(msg) {
  console.log(`[sync-vosk-browser] ${msg}`);
}

async function main() {
  mkdirSync(dirname(OUT_FILE), { recursive: true });
  mkdirSync(TMP_DIR, { recursive: true });
  rmSync(SIDECAR, { force: true });

  const tgzPath = resolve(TMP_DIR, `vosk-browser-${VERSION}.tgz`);
  log(`Downloading ${NPM_TARBALL}`);
  const res = await fetch(NPM_TARBALL, { redirect: "follow" });
  if (!res.ok) {
    throw new Error(`npm fetch failed: HTTP ${res.status} ${res.statusText}`);
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(tgzPath));

  log(`Extracting dist/vosk.js`);
  const extractDir = resolve(TMP_DIR, `vosk-browser-${VERSION}`);
  rmSync(extractDir, { recursive: true, force: true });
  mkdirSync(extractDir, { recursive: true });
  await extract({ file: tgzPath, cwd: extractDir });

  const extracted = resolve(extractDir, "package/dist/vosk.js");
  if (!existsSync(extracted)) {
    throw new Error(`dist/vosk.js not found at ${extracted}`);
  }
  renameSync(extracted, OUT_FILE);

  const bytes = statSync(OUT_FILE).size;
  const sha256 = createHash("sha256").update(readFileSync(OUT_FILE)).digest("hex");

  writeFileSync(
    SIDECAR,
    JSON.stringify(
      {
        version: VERSION,
        url: "/api/v1/vosk.js",
        bytes,
        sha256,
        syncedAt: new Date().toISOString(),
      },
      null,
      2,
    ),
  );

  rmSync(tgzPath, { force: true });
  rmSync(extractDir, { recursive: true, force: true });

  log(`synced vosk-browser@${VERSION} (${bytes} bytes, sha256=${sha256})`);
}

main().catch((err) => {
  console.error("[sync-vosk-browser] FAILED");
  console.error(err);
  process.exit(1);
});