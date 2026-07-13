// Minimal vanilla JS demo for the vosk-browser bundle.
//
// 1. Fetch /api/v1/manifest.json to discover the available models.
// 2. Inject <script src="/api/v1/vosk.js"> and wait for window.Vosk.
// 3. Call Vosk.createModel(absoluteModelUrl) with a 180s timeout.
// 4. Pipe getUserMedia audio (or an uploaded file) into the recognizer.

const MANIFEST_URL = new URL("../api/v1/manifest.json", import.meta.url).href;
const VOSK_JS_URL = new URL("../api/v1/vosk.js", import.meta.url).href;
const MODEL_LOAD_TIMEOUT_MS = 180_000;
const FILE_CHUNK_SAMPLES = 4000;

const els = {
  mic: document.getElementById("mic"),
  micStop: document.getElementById("mic-stop"),
  file: document.getElementById("file"),
  phase: document.getElementById("phase"),
  partial: document.getElementById("partial"),
  final: document.getElementById("final"),
};

function setPhase(msg) {
  els.phase.textContent = msg;
  console.log("[demo]", msg);
}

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

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(
      () => reject(new Error(`${label} timed out after ${ms} ms`)),
      ms,
    );
    promise.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}

function absoluteModelUrl(entry) {
  const u = entry.url.startsWith("/") ? entry.url : "/" + entry.url;
  return new URL(u, window.location.origin).href;
}

async function loadModelFromManifest() {
  setPhase("Fetching manifest…");
  const manifest = await fetch(MANIFEST_URL, { cache: "force-cache" }).then(
    (r) => {
      if (!r.ok) throw new Error(`manifest ${r.status}`);
      return r.json();
    },
  );

  setPhase(`Loading vosk-browser bundle (${MANIFEST_URL.replace(window.location.origin, "")})…`);
  await loadScript(VOSK_JS_URL);
  if (!window.Vosk || typeof window.Vosk.createModel !== "function") {
    throw new Error("window.Vosk.createModel missing after script load");
  }

  const entry = manifest.models[0];
  if (!entry) throw new Error("manifest contains no models");

  const url = absoluteModelUrl(entry);
  setPhase(`Downloading model ${entry.id} (≈ ${(entry.bytes / 1e6).toFixed(0)} MB)…`);
  const model = await withTimeout(
    window.Vosk.createModel(url),
    MODEL_LOAD_TIMEOUT_MS,
    "createModel",
  );
  return model;
}

function makeRecognizer(model) {
  const recognizer = new model.KaldiRecognizer(16000);
  recognizer.setWords(true);
  recognizer.setPartialWords(false);
  recognizer.on("partialresult", (msg) => {
    els.partial.textContent = msg.result.partial;
  });
  recognizer.on("result", (msg) => {
    const text = msg.result.text;
    if (!text) return;
    els.final.textContent += text + "\n";
    els.partial.textContent = "";
  });
  return recognizer;
}

function downsampleTo16kMono(buffer) {
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const targetRate = 16000;
  const offline = new OfflineAudioContext(
    1,
    Math.ceil(buffer.duration * targetRate),
    targetRate,
  );
  const src = offline.createBufferSource();
  src.buffer = buffer;
  src.connect(offline.destination);
  src.start(0);
  return ctx.startRendering().then(() => offline.startRendering());
}

async function transcribeFile(file, model) {
  setPhase(`Decoding ${file.name}…`);
  const arrayBuffer = await file.arrayBuffer();
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const decoded = await audioCtx.decodeAudioData(arrayBuffer);
  const mono = await downsampleTo16kMono(decoded);
  const channel = mono.getChannelData(0);

  const recognizer = makeRecognizer(model);
  setPhase(`Streaming ${file.name}…`);
  for (let i = 0; i < channel.length; i += FILE_CHUNK_SAMPLES) {
    recognizer.acceptWaveform(
      channel.subarray(i, Math.min(i + FILE_CHUNK_SAMPLES, channel.length)),
    );
  }
  recognizer.retrain();
  recognizer.stop();
  setPhase("Done.");
}

let mediaStream = null;
let scriptNode = null;

async function startMic(model) {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("getUserMedia not available; serve this page over HTTPS");
  }
  setPhase("Requesting microphone…");
  mediaStream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      sampleRate: 16000,
      echoCancellation: true,
      noiseSuppression: true,
    },
    video: false,
  });
  const audioCtx = new (window.AudioContext || window.webkitAudioContext)({
    sampleRate: 16000,
  });
  const source = audioCtx.createMediaStreamSource(mediaStream);
  const recognizer = makeRecognizer(model);
  scriptNode = audioCtx.createScriptProcessor(4096, 1, 1);
  scriptNode.onaudioprocess = (event) => {
    try {
      recognizer.acceptWaveform(event.inputBuffer);
    } catch (err) {
      console.error("acceptWaveform failed", err);
    }
  };
  source.connect(scriptNode);
  scriptNode.connect(audioCtx.destination);
  setPhase("Listening…");
}

function stopMic() {
  if (scriptNode) {
    scriptNode.disconnect();
    scriptNode.onaudioprocess = null;
    scriptNode = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  setPhase("Stopped.");
}

(async function main() {
  let model;
  try {
    model = await loadModelFromManifest();
    setPhase("Model loaded. Click Start mic or pick a file.");
    els.mic.disabled = false;
    els.file.disabled = false;
  } catch (err) {
    setPhase(`Failed: ${err.message}`);
    return;
  }

  els.mic.addEventListener("click", async () => {
    els.mic.disabled = true;
    try {
      await startMic(model);
      els.micStop.disabled = false;
    } catch (err) {
      setPhase(`Mic failed: ${err.message}`);
      els.mic.disabled = false;
    }
  });
  els.micStop.addEventListener("click", () => {
    stopMic();
    els.mic.disabled = false;
    els.micStop.disabled = true;
  });
  els.file.addEventListener("change", async (ev) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    els.file.disabled = true;
    els.mic.disabled = true;
    try {
      await transcribeFile(file, model);
    } catch (err) {
      setPhase(`File failed: ${err.message}`);
    } finally {
      els.file.disabled = false;
      els.mic.disabled = false;
      els.file.value = "";
    }
  });
})();