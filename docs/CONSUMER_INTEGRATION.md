# Consumer integration (NotesAI)

The NotesAI SPA fetches three files from this service at runtime:

1. `/api/v1/manifest.json` — the catalog (cache 5 min).
2. `/api/v1/vosk.js` — the `vosk-browser` UMD bundle (cache 1 year,
   immutable).
3. `/api/v1/model/{id}/v{version}/flat.tar.gz` — the model archive
   (cache 1 year, immutable).

The service is configured via a single env var:

```
# frontend/.env.production
REACT_APP_VOSK_SERVICE_ORIGIN=https://vosk.notesai.app
```

For local development, point this at a tunnel/proxy or a local mock
that serves the same shape.

## Helper module

`frontend/src/services/vosk/config.js`:

```js
const ORIGIN =
  (typeof process !== "undefined" &&
    process.env?.REACT_APP_VOSK_SERVICE_ORIGIN) ||
  "https://vosk.notesai.app";

export const VOSK_SERVICE_ORIGIN = ORIGIN.replace(/\/+$/, "");
export const VOSK_MANIFEST_URL = `${VOSK_SERVICE_ORIGIN}/api/v1/manifest.json`;
export const VOSK_JS_URL = `${VOSK_SERVICE_ORIGIN}/api/v1/vosk.js`;

export const voskModelUrl = (entry) =>
  `${VOSK_SERVICE_ORIGIN}${entry.url.startsWith("/") ? entry.url : "/" + entry.url}`;
```

## Bootstrap snippet

```js
import {
  VOSK_JS_URL,
  VOSK_MANIFEST_URL,
  voskModelUrl,
} from "@/services/vosk/config";

const MODEL_LOAD_TIMEOUT_MS = 180_000;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = src;
    s.crossOrigin = "anonymous";
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load script ${src}`));
    document.head.appendChild(s);
  });
}

export async function createClientSystemSttRecognizer(modelId) {
  const manifest = await fetch(VOSK_MANIFEST_URL, { cache: "force-cache" })
    .then((r) => {
      if (!r.ok) throw new Error(`manifest ${r.status}`);
      return r.json();
    });

  await loadScript(VOSK_JS_URL);
  if (!window.Vosk || typeof window.Vosk.createModel !== "function") {
    throw new Error("window.Vosk.createModel missing");
  }

  const entry =
    manifest.models.find((m) => m.id === modelId) ?? manifest.models[0];
  const model = await Promise.race([
    window.Vosk.createModel(voskModelUrl(entry)),
    new Promise((_, rej) =>
      setTimeout(() => rej(new Error("createModel timed out")), MODEL_LOAD_TIMEOUT_MS),
    ),
  ]);

  const recognizer = new model.KaldiRecognizer(16000);
  recognizer.setWords(true);
  recognizer.setPartialWords(false);
  return recognizer;
}
```

## Error handling

If the fetch or the script load fails, surface a toast:

> "Could not reach the Vosk service. Check
> REACT_APP_VOSK_SERVICE_ORIGIN or your network."

Do **not** fall back to a same-origin `/vendors/vosk.js` candidate in
production — those files no longer ship in the SPA. (The local-dev
fallback path remains in the loader but is documented as a debugging
escape hatch, not a production code path.)

## Caching notes

- The browser cache is the source of truth for `vosk.js` and the
  model archive. The immutable cache header means they live in the
  cache for a year without revalidation.
- The manifest short-caches (5 min) so a new model release is
  picked up without a consumer redeploy.
- The service uses `Cross-Origin-Resource-Policy: cross-origin` so
  embedding the assets in a cross-origin page (the GitHub Pages SPA,
  the Render SPA, localhost dev) works without CORP rejection.

## See also

- [`../docs/vosk-service-plan.md`](../../docs/vosk-service-plan.md) —
  the design plan that produced this repo.
- [`./API.md`](./API.md) — full URL contract.
- [`./MODEL_PACKAGING.md`](./MODEL_PACKAGING.md) — how archives are
  built.