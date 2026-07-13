# Security

This repo hosts static files only. There is no database, no API
endpoint that accepts writes, and no audio is ever sent to the service.
The only attack surface is bandwidth theft.

## Reporting

If you suspect abuse (excessive traffic, scraping the model archive,
etc.), email **security@notesai.app** with as much detail as you can:
timestamps, the requester IP if known, the user-agent, and which
artifact is being targeted.

We do not run a bug-bounty programme for this static-asset CDN.

## Attack surface

| Endpoint | Method | Sensitive? | Notes |
|---|---|---|---|
| `/` | GET | No | Landing page |
| `/demo/` | GET | No | Static smoke test |
| `/api/v1/vosk.js` | GET | No | UMD bundle (~5.6 MB) |
| `/api/v1/manifest.json` | GET | No | Catalog JSON |
| `/api/v1/health.json` | GET | No | Health JSON |
| `/api/v1/model/...` | GET | No | Model tarball (~40 MB) |

There are no POSTs, no cookies, no auth headers. The only realistic
risk is "someone else serves our 40 MB tarball from their hot-linking
blog post" — i.e. bandwidth theft.

## Mitigations (configured at the Vercel / CDN layer)

These are not configured in this repo. Apply them in the Vercel
dashboard or via the Vercel Firewall API.

1. **Referer allowlist** (recommended):
   ```
   Allow: https://app.magicnotesai.com/*
   Allow: https://*.onrender.com/*
   Allow: https://magicnotesai.github.io/*
   ```
   Block all other referers to `/api/v1/**` with a 403.
2. **Per-IP rate limit** at the CDN edge (Vercel Pro plan feature).
3. **Token signing** (future, if abuse gets bad): mint a short-lived
   signed URL for the model archive from a Vercel Function and have
   the consumer refresh it before each `Vosk.createModel()`. This
   would require a serverless function and is out of scope for this
   repo today.

## `vosk-browser` CVEs

We pin `vosk-browser` to a specific version (`0.0.8` as of this
writeup). Bumps are explicit:

1. Edit `VERSION` in `scripts/sync-vosk-browser.mjs`.
2. `npm run fetch:lib && npm run build:manifest && npm run verify`.
3. Smoke-test `/demo/` in a preview deploy.
4. Commit, push tag.

A Dependabot config for the npm package is intentionally **not**
included — silent upgrades of the WASM bundle are the kind of change
that should require a human in the loop. Pin and bump manually.

## What we do NOT host

- No Python code, no Docker images, no serverless functions.
- No PHI, no PII, no audio recordings.
- No write APIs.

If you find a path that accepts writes or returns sensitive data, that
is a bug — please report it.