// scripts/package-model.mjs
//
// Downloads the alphacephei Vosk model zip, re-archives it as a
// flat-root tarball (one component stripped), computes SHA-256, and
// writes a checksums.json sidecar next to the tar.
//
// Flat-root layout is mandatory: vosk-browser's downloadAndExtract()
// calls Module.ArchiveHelper.Extract(archive, out, /*stripFirst*/ true)
// which strips exactly one path component. If the archive contains
// vosk-model-small-en-us-0.15/am/final.mdl the recognizer will fail to
// find its assets.
//
// We use the Node `tar` package (cross-platform) rather than the
// GNU-tar-only `--transform` CLI flag.

import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { extract } from "tar";

const MODELS = [
  {
    id: "vosk-model-small-en-us-0.15",
    version: "0.15",
    language: "en-US",
    size: "small",
    license: "Apache-2.0",
    source: "https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip",
  },
];

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const TMP_DIR = resolve(ROOT, ".tmp");
const MODEL_ROOT = resolve(ROOT, "public/api/v1/model");

function log(msg) {
  console.log(`[package-model] ${msg}`);
}

async function ensureZip(zipPath, url) {
  if (existsSync(zipPath)) {
    log(`Reusing cached zip ${zipPath}`);
    return;
  }
  log(`Downloading ${url}`);
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) {
    throw new Error(`model fetch failed: HTTP ${res.status} ${res.statusText}`);
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(zipPath));
}

async function extractZip(zipPath, destDir) {
  rmSync(destDir, { recursive: true, force: true });
  mkdirSync(destDir, { recursive: true });
  if (process.platform === "win32") {
    const { spawn } = await import("node:child_process");
    await new Promise((res, rej) => {
      const p = spawn(
        "powershell",
        ["-NoProfile", "-Command", `Expand-Archive -LiteralPath "${zipPath}" -DestinationPath "${destDir}"`],
        { stdio: "inherit" },
      );
      p.on("exit", (code) => (code === 0 ? res() : rej(new Error(`Expand-Archive exit ${code}`))));
    });
  } else {
    const { spawn } = await import("node:child_process");
    await new Promise((res, rej) => {
      const p = spawn("unzip", ["-q", zipPath, "-d", destDir], { stdio: "inherit" });
      p.on("exit", (code) => (code === 0 ? res() : rej(new Error(`unzip exit ${code}`))));
    });
  }
}

async function buildFlatTar(modelRoot, outFile) {
  // modelRoot contains a single sub-folder like vosk-model-small-en-us-0.15/
  // We re-archive with a transform that strips that one component.
  const { create } = await import("tar");
  await create(
    {
      gzip: true,
      file: outFile,
      cwd: modelRoot,
      portable: true,
      transform: (entry) => {
        const parts = entry.path.split("/");
        if (parts.length > 1) {
          entry.path = parts.slice(1).join("/");
        }
        return entry;
      },
    },
    ["."],
  );
}

async function packageOne(meta) {
  const modelDir = resolve(MODEL_ROOT, meta.id, `v${meta.version}`);
  mkdirSync(modelDir, { recursive: true });

  const zipPath = resolve(TMP_DIR, `${meta.id}.zip`);
  const extractDir = resolve(TMP_DIR, `${meta.id}-extract`);
  const tmpRoot = resolve(TMP_DIR, `${meta.id}-root`);
  const outFile = resolve(modelDir, "flat.tar.gz");
  const sidecar = resolve(modelDir, "checksums.json");

  try {
    await ensureZip(zipPath, meta.source);
    await extractZip(zipPath, extractDir);

    rmSync(tmpRoot, { recursive: true, force: true });
    mkdirSync(tmpRoot, { recursive: true });

    const { readdirSync } = await import("node:fs");
    const top = readdirSync(extractDir);
    if (top.length !== 1) {
      throw new Error(`expected single top-level entry, got: ${top.join(", ")}`);
    }
    const inner = resolve(extractDir, top[0]);
    // Move contents up so cwd has only model folders at root.
    for (const name of readdirSync(inner)) {
      const { renameSync } = await import("node:fs");
      renameSync(join(inner, name), join(tmpRoot, name));
    }

    log(`Re-archiving ${meta.id} v${meta.version} → ${outFile}`);
    await buildFlatTar(tmpRoot, outFile);

    const buf = readFileSync(outFile);
    const sha256 = createHash("sha256").update(buf).digest("hex");
    const bytes = statSync(outFile).size;

    writeFileSync(
      sidecar,
      JSON.stringify(
        {
          file: "flat.tar.gz",
          bytes,
          sha256,
          source: meta.source,
          packagedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    );
    log(`packaged ${meta.id} v${meta.version} (${bytes} bytes, sha256=${sha256})`);

    return { id: meta.id, version: meta.version, file: "flat.tar.gz", bytes, sha256 };
  } finally {
    rmSync(zipPath, { force: true });
    rmSync(extractDir, { recursive: true, force: true });
    rmSync(tmpRoot, { recursive: true, force: true });
  }
}

async function main() {
  mkdirSync(TMP_DIR, { recursive: true });
  mkdirSync(MODEL_ROOT, { recursive: true });

  const results = [];
  for (const meta of MODELS) {
    results.push(await packageOne(meta));
  }

  // Persist the index that write-manifest.mjs reads.
  writeFileSync(
    resolve(ROOT, "scripts/.package-model.json"),
    JSON.stringify(
      results.map((r, i) => ({
        ...MODELS[i],
        file: r.file,
        bytes: r.bytes,
        sha256: r.sha256,
      })),
      null,
      2,
    ),
  );
}

main().catch((err) => {
  console.error("[package-model] FAILED");
  console.error(err);
  process.exit(1);
});