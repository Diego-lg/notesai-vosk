// scripts/verify-checksums.mjs
//
// Re-runs the upstream download + re-archive step and asserts that the
// resulting SHA-256 matches the value committed to
// public/api/v1/model/<id>/v<ver>/checksums.json. CI runs this on PRs
// to detect model-drift (alphacephei replaced the zip with a new one
// without bumping version, etc.).

import { createWriteStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { extract } from "tar";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "..");
const MODEL_ROOT = resolve(ROOT, "public/api/v1/model");
const TMP_DIR = resolve(ROOT, ".tmp-verify");

function log(msg) {
  console.log(`[verify-checksums] ${msg}`);
}

async function ensureZip(zipPath, url) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`fetch ${url} → HTTP ${res.status}`);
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

async function packageFresh(meta, outFile) {
  const zipPath = resolve(TMP_DIR, `${meta.id}.zip`);
  const extractDir = resolve(TMP_DIR, `${meta.id}-extract`);
  const tmpRoot = resolve(TMP_DIR, `${meta.id}-root`);

  await ensureZip(zipPath, meta.source);
  await extractZip(zipPath, extractDir);

  rmSync(tmpRoot, { recursive: true, force: true });
  mkdirSync(tmpRoot, { recursive: true });

  const { readdirSync, renameSync } = await import("node:fs");
  const top = readdirSync(extractDir);
  if (top.length !== 1) throw new Error(`expected single top-level entry in zip, got ${top.join(", ")}`);
  const inner = resolve(extractDir, top[0]);
  for (const name of readdirSync(inner)) {
    renameSync(join(inner, name), join(tmpRoot, name));
  }

  const { create } = await import("tar");
  await create(
    {
      gzip: true,
      file: outFile,
      cwd: tmpRoot,
      portable: true,
      transform: (entry) => {
        const parts = entry.path.split("/");
        if (parts.length > 1) entry.path = parts.slice(1).join("/");
        return entry;
      },
    },
    ["."],
  );

  rmSync(zipPath, { force: true });
  rmSync(extractDir, { recursive: true, force: true });
  rmSync(tmpRoot, { recursive: true, force: true });
}

async function verifyOne(meta) {
  const dir = resolve(MODEL_ROOT, meta.id, `v${meta.version}`);
  const sidecarPath = resolve(dir, "checksums.json");
  if (!existsSync(sidecarPath)) {
    throw new Error(`missing checksums.json for ${meta.id} v${meta.version} — run \`npm run fetch:model\``);
  }
  const expected = JSON.parse(readFileSync(sidecarPath, "utf8"));

  const freshPath = resolve(TMP_DIR, `${meta.id}-${meta.version}-flat.tar.gz`);
  await packageFresh(meta, freshPath);

  const actualBytes = statSync(freshPath).size;
  const actualSha = createHash("sha256").update(readFileSync(freshPath)).digest("hex");

  rmSync(freshPath, { force: true });

  if (actualBytes !== expected.bytes) {
    throw new Error(
      `size drift for ${meta.id} v${meta.version}: expected ${expected.bytes}, got ${actualBytes}`,
    );
  }
  if (actualSha !== expected.sha256) {
    throw new Error(
      `sha256 drift for ${meta.id} v${meta.version}:\n  expected ${expected.sha256}\n  actual   ${actualSha}`,
    );
  }
  log(`ok  ${meta.id} v${meta.version} (${actualBytes} bytes, sha256=${actualSha})`);
}

async function verifyLib() {
  const sidecarPath = resolve(HERE, ".vosk-browser.json");
  if (!existsSync(sidecarPath)) {
    throw new Error(`missing .vosk-browser.json — run \`npm run fetch:lib\``);
  }
  const expected = JSON.parse(readFileSync(sidecarPath, "utf8"));
  // Re-derive from the committed bundle to catch tampering / drift.
  const outFile = resolve(ROOT, "public/api/v1/vosk.js");
  if (!existsSync(outFile)) {
    throw new Error(`missing ${outFile} — run \`npm run fetch:lib\``);
  }
  const actualBytes = statSync(outFile).size;
  const actualSha = createHash("sha256").update(readFileSync(outFile)).digest("hex");
  if (actualBytes !== expected.bytes || actualSha !== expected.sha256) {
    throw new Error(
      `vosk-browser drift: expected ${expected.bytes}/${expected.sha256}, got ${actualBytes}/${actualSha}`,
    );
  }
  log(`ok  vosk-browser@${expected.version} (${actualBytes} bytes, sha256=${actualSha})`);
}

async function main() {
  mkdirSync(TMP_DIR, { recursive: true });
  try {
    await verifyLib();

    // Walk public/api/v1/model/*/v* and read the .package-model.json
    // index to know what to verify.
    const idxPath = resolve(HERE, ".package-model.json");
    if (!existsSync(idxPath)) {
      throw new Error(`missing ${idxPath} — run \`npm run fetch:model\``);
    }
    const models = JSON.parse(readFileSync(idxPath, "utf8"));
    for (const m of models) {
      await verifyOne(m);
    }
    log("all checksums match");
  } finally {
    rmSync(TMP_DIR, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error("[verify-checksums] FAILED");
  console.error(err);
  process.exit(1);
});