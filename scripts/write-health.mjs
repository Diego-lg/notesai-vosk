// scripts/write-health.mjs
//
// Emits public/api/v1/health.json (status/version/updated) and patches
// the <meta name="build-time"> tag in public/index.html in place so the
// landing page shows the deploy timestamp.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const HEALTH_OUT = resolve(ROOT, "public/api/v1/health.json");
const INDEX_HTML = resolve(ROOT, "public/index.html");
const PKG = resolve(ROOT, "package.json");

function log(msg) {
  console.log(`[write-health] ${msg}`);
}

function main() {
  const pkg = JSON.parse(readFileSync(PKG, "utf8"));
  const updated = new Date().toISOString();

  const health = {
    status: "ok",
    version: pkg.version,
    updated,
    service: pkg.name,
  };

  mkdirSync(dirname(HEALTH_OUT), { recursive: true });
  writeFileSync(HEALTH_OUT, JSON.stringify(health, null, 2) + "\n");
  log(`wrote ${HEALTH_OUT}`);

  let html = readFileSync(INDEX_HTML, "utf8");
  html = html.replace(/content="__BUILD_TIME__"/g, `content="${updated}"`);
  html = html.replace(/<time>__BUILD_TIME__<\/time>/g, `<time datetime="${updated}">${updated}</time>`);
  writeFileSync(INDEX_HTML, html);
  log(`patched ${INDEX_HTML} with build time ${updated}`);
}

main();