// scripts/write-manifest.mjs
//
// Emits public/api/v1/manifest.json by combining the metadata sidecars
// from sync-vosk-browser.mjs and package-model.mjs with the hard-coded
// model catalog. The shape of the manifest is the public API contract.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const OUT = resolve(ROOT, "public/api/v1/manifest.json");

function log(msg) {
  console.log(`[write-manifest] ${msg}`);
}

function loadSidecar(file) {
  const p = resolve(HERE, file);
  return JSON.parse(readFileSync(p, "utf8"));
}

function main() {
  const lib = loadSidecar(".vosk-browser.json");
  const models = loadSidecar(".package-model.json").map((m) => ({
    id: m.id,
    language: m.language,
    size: m.size,
    version: m.version,
    archive: m.file,
    url: `/api/v1/model/${m.id}/v${m.version}/${m.file}`,
    sha256: m.sha256,
    bytes: m.bytes,
    license: m.license,
    source: m.source,
  }));

  const manifest = {
    version: 1,
    updated: new Date().toISOString(),
    voskBrowser: {
      version: lib.version,
      url: lib.url,
      sha256: lib.sha256,
      bytes: lib.bytes,
    },
    models,
  };

  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(manifest, null, 2) + "\n");

  log(`wrote ${OUT}`);
  for (const m of models) {
    log(`  model ${m.id} v${m.version} → ${m.url} (${m.bytes} bytes)`);
  }
}

main();