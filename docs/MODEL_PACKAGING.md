# Model packaging

Each model archive served at `/api/v1/model/{id}/v{version}/flat.tar.gz`
is a Kaldi model folder re-tarred with **one** top-level component
stripped. This document explains why and how.

## Why flat-root matters

`vosk-browser`'s `downloadAndExtract` helper does this (paraphrased
from `lib/src/model.ts`):

```ts
Module.ArchiveHelper.Extract(archivePath, outputPath, /*stripFirst*/ true);
```

`stripFirstComponent=true` strips exactly **one** leading path
component. If the archive contains:

```
vosk-model-small-en-us-0.15/am/final.mdl
vosk-model-small-en-us-0.15/conf/mfcc.conf
vosk-model-small-en-us-0.15/graph/HCLG.fst
```

…the recognizer will try to open `am/final.mdl` *relative to* the
extracted root, fail to find it, and throw. The archive must therefore
look like:

```
am/final.mdl
conf/mfcc.conf
graph/HCLG.fst
```

## What we ship

For `vosk-model-small-en-us-0.15` we ship a single archive per version:

```
public/api/v1/model/vosk-model-small-en-us-0.15/v0.15/flat.tar.gz
```

To roll forward to v0.16 we add a new directory
`v0.16/flat.tar.gz`. Old URLs keep serving the old version forever
(immutable cache headers) and consumers that have already cached
`/v0.15/flat.tar.gz` continue to work without re-downloading.

## How the archive is built

`scripts/package-model.mjs`:

1. Download the alphacephei zip into `.tmp/<id>.zip`.
2. Extract it (PowerShell `Expand-Archive` on Windows, `unzip` on
   Linux/macOS) into `.tmp/<id>-extract/`. The zip contains a single
   top-level folder, e.g. `vosk-model-small-en-us-0.15/`.
3. Move everything inside that single folder up by one level into
   `.tmp/<id>-root/`. The result has `am/`, `conf/`, `graph/`,
   `ivector/`, `README` at the root.
4. Use the Node `tar` package to re-archive that root into a
   gzipped tarball, applying a per-entry transform that strips one
   leading path component. This works cross-platform; we deliberately
   do not rely on the GNU-only `tar --transform` CLI flag.
5. Compute the SHA-256 of the tarball and write it to
   `<version>/checksums.json` next to it.

## Verification

Before a release, `scripts/verify-checksums.mjs` re-downloads the
upstream zip and re-archives it, then asserts the resulting SHA-256
matches the committed `checksums.json`. CI fails the release on any
drift.

Manually:

```bash
tar -tzf public/api/v1/model/vosk-model-small-en-us-0.15/v0.15/flat.tar.gz | head
# expect:
#   am/
#   conf/
#   graph/
#   ivector/
#   README
```

## Adding a second model

1. Append an entry to the `MODELS` array in
   `scripts/package-model.mjs` (id, version, language, size, license,
   source).
2. Append a `directory:` line to `vercel.json` headers if the new
   version segment changes the path depth.
3. Run `npm run fetch:model && npm run build:manifest && npm run verify`.
4. Commit and push a tag.

The manifest writer picks up the new entry automatically by scanning
`scripts/.package-model.json`.