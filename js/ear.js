// Oído de la app: manda a analizar un archivo o lo que entra por el micrófono.
import { RATE, chirp, createReducer } from './listen.js';

let worker, jobs = new Map(), next = 0;
function ask(message) {
  worker ??= Object.assign(new Worker(new URL('./listen-worker.js', import.meta.url), { type: 'module' }), {
    onmessage({ data }) { jobs.get(data.id).resolve(data.result); jobs.delete(data.id); },
    onerror(e) { for (const job of jobs.values()) job.reject(e); jobs.clear(); worker = null; },
  });
  return new Promise((resolve, reject) => {
    jobs.set(++next, { resolve, reject });
    worker.postMessage({ id: next, ...message });
  });
}
export const analyzeInBackground = (signal) => ask({ signal });

export async function analyzeFile(blob) {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  const signal = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const data = audio.getChannelData(c);
    for (let i = 0; i < data.length; i++) signal[i] += data[i] / audio.numberOfChannels;
  }
  return analyzeInBackground(signal);
}

// Graba hasta que se llame stop(). Las capturas quedan en memoria y no salen del celular.
export async function openMicrophone(ctx) {
  if (navigator.audioSession) navigator.audioSession.type = 'play-and-record';
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  });
  await ctx.audioWorklet.addModule(new URL('./recorder.js', import.meta.url));
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'recorder', { numberOfOutputs: 0 });
  source.connect(node);

  const reduce = createReducer(ctx.sampleRate);
  let small = [], start = null, level = 0;
  const raw = [];
  let rawStart;
  node.port.onmessage = ({ data }) => {
    start ??= data.time;
    rawStart ??= data.time;
    if (raw.length * data.data.length < ctx.sampleRate * 4) raw.push(data.data);
    reduce(data.data, small);
    let e = 0;
    for (const x of data.data) e += x * x;
    level = level * 0.9 + Math.sqrt(e / data.data.length) * 0.1;
  };

  // Tres silbidos para medir el retraso entre el parlante y el micrófono.
  const wave = chirp(ctx.sampleRate);
  const buffer = ctx.createBuffer(1, wave.length, ctx.sampleRate);
  buffer.copyToChannel(wave, 0);
  const times = [0.7, 1.15, 1.6].map((d) => ctx.currentTime + d);
  for (const t of times) {
    const src = ctx.createBufferSource(), amp = ctx.createGain();
    src.buffer = buffer;
    amp.gain.value = 0.5;
    src.connect(amp).connect(ctx.destination);
    src.start(t);
  }

  let delay;
  return {
    get seconds() { return small.length / RATE; },
    get level() { return level; },
    get start() { return start; },
    begin() { small = []; start = null; },
    signal: () => Float32Array.from(small),
    // Segundos entre programar un sonido y que el micrófono lo oiga; null si no se alcanzó a oír.
    delay() {
      return (delay ??= (() => {
        const all = new Float32Array(raw.reduce((n, c) => n + c.length, 0));
        let p = 0;
        for (const c of raw) { all.set(c, p); p += c.length; }
        return ask({ raw: all, rate: ctx.sampleRate, start: rawStart, times });
      })());
    },
    stop() {
      source.disconnect();
      node.port.onmessage = null;
      for (const track of stream.getTracks()) track.stop();
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    },
  };
}
