# API

This service is a static-file CDN. Every endpoint is a `GET` against a
public URL. There are no auth tokens, no POSTs, no rate-limiting beyond
what Vercel/CDN provides.

## URL contract

| Method | Path | Cache | CORS | Response |
|---|---|---|---|---|
| GET | `/api/v1/vosk.js` | `immutable, 1 year` | `*` | UMD bundle, `application/javascript` |
| GET | `/api/v1/manifest.json` | `5 min, must-revalidate` | `*` | JSON catalog |
| GET | `/api/v1/health.json` | `60 s` | `*` | JSON health check |
| GET | `/api/v1/model/{id}/v{ver}/{file}` | `immutable, 1 year` | `*` | tarball, `application/gzip` |
| GET | `/` | n/a | n/a | Static landing page |
| GET | `/demo/` | n/a | n/a | Static smoke-test page |
| GET | `/api` | n/a | n/a | 308 → `/api/v1/manifest.json` |
| GET | `/api/v1` | n/a | n/a | 308 → `/api/v1/manifest.json` |

## Endpoints

### `GET /api/v1/manifest.json`

Returns the catalog of available assets. Consumers should fetch this
first, then resolve `voskBrowser.url` and `models[i].url` against the
service origin.

```json
{
  "version": 1,
  "updated": "2026-07-13T13:41:49.000Z",
  "voskBrowser": {
    "version": "0.0.8",
    "url": "/api/v1/vosk.js",
    "sha256": "…",
    "bytes": 5817459
  },
  "models": [
    {
      "id": "vosk-model-small-en-us-0.15",
      "language": "en-US",
      "size": "small",
      "version": "0.15",
      "archive": "vosk-model-small-en-us-0.15-flat.tar.gz",
      "url": "/api/v1/model/vosk-model-small-en-us-0.15/v0.15/flat.tar.gz",
      "sha256": "…",
      "bytes": 41160649,
      "license": "Apache-2.0",
      "source": "https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip"
    }
  ]
}
```

### `GET /api/v1/health.json`

```json
{
  "status": "ok",
  "version": "0.1.0",
  "updated": "2026-07-13T13:41:49.000Z",
  "service": "notesai-vosk-service"
}
```

### `GET /api/v1/vosk.js`

UMD bundle exporting `window.Vosk` (with `createModel`, `KaldiRecognizer`,
…).

### `GET /api/v1/model/{id}/v{ver}/{file}`

Flat-root tarball of a Kaldi model. `vosk-browser`'s
`downloadAndExtract()` extracts it with `stripFirstComponent=true`,
expecting the Kaldi folders (`am/`, `conf/`, `graph/`, …) at the archive
root.

## Caching & versioning

- `vosk.js` and model archives are served with
  `Cache-Control: public, max-age=31536000, immutable`. Old URLs
  stay cached after a version bump because the version is in the path.
- `manifest.json` is short-cached (`300 s`) so consumers pick up new
  versions without a redeploy.
- `health.json` is short-cached (`60 s`) and is intended for liveness
  probes only.

## CORS

All `/api/v1/**` paths return:

```
Access-Control-Allow-Origin: *
Access-Control-Allow-Methods: GET, HEAD, OPTIONS
Cross-Origin-Resource-Policy: cross-origin
```

This matches the consumer's `crossorigin="anonymous"` pattern. There is
no `Access-Control-Allow-Credentials` because no cookies or auth
headers are exchanged.

## Curl smoke tests

```bash
# Headers on the bundle
curl -sI https://vosk.notesai.app/api/v1/vosk.js | head

# CORS preflight
curl -sI -X OPTIONS \
     -H "Origin: https://app.magicnotesai.com" \
     -H "Access-Control-Request-Method: GET" \
     https://vosk.notesai.app/api/v1/vosk.js | head

# Inspect the manifest
curl -s https://vosk.notesai.app/api/v1/manifest.json | jq

# Inspect the flat-root layout
curl -s https://vosk.notesai.app/api/v1/model/vosk-model-small-en-us-0.15/v0.15/flat.tar.gz \
  | tar -tzf - | head
```