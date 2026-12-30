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
const analyzeInBackground = (signal) => ask({ signal });

export async function analyzeFile(blob) {
  const audio = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await blob.arrayBuffer());
  const signal = new Float32Array(audio.length);
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const data = audio.getChannelData(c);
    for (let i = 0; i < data.length; i++) signal[i] += data[i] / audio.numberOfChannels;
  }
  return analyzeInBackground(signal);
}

async function openInput(ctx, inputs) {
  if (navigator.audioSession) navigator.audioSession.type = 'play-and-record';
  const raw = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
  let stream = await navigator.mediaDevices.getUserMedia({ audio: raw });
  // Con audífonos inalámbricos se prefiere el micrófono del celular: el de ellos baja la calidad de todo.
  const wireless = /bluetooth|hands-?free|manos libres/i;
  if (wireless.test(stream.getAudioTracks()[0].label)) {
    const own = (await navigator.mediaDevices.enumerateDevices())
      .find((d) => d.kind === 'audioinput' && !['default', 'communications'].includes(d.deviceId) && !wireless.test(d.label));
    if (own) {
      for (const track of stream.getTracks()) track.stop();
      stream = await navigator.mediaDevices.getUserMedia({ audio: { ...raw, deviceId: { exact: own.deviceId } } });
    }
  }
  await ctx.audioWorklet.addModule(new URL('./recorder.js', import.meta.url));
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'recorder', { numberOfInputs: inputs, numberOfOutputs: 0, channelCount: 1, channelCountMode: 'explicit' });
  source.connect(node, 0, 0);
  return {
    node, stream,
    close() {
      source.disconnect();
      node.port.onmessage = null;
      for (const track of stream.getTracks()) track.stop();
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    },
  };
}

// Tres silbidos para medir el retraso entre el parlante y el micrófono. Devuelve cuándo suenan.
function whistle(ctx, target) {
  const wave = chirp(ctx.sampleRate);
  const buffer = ctx.createBuffer(1, wave.length, ctx.sampleRate);
  buffer.copyToChannel(wave, 0);
  const times = [0.7, 1.15, 1.6].map((d) => ctx.currentTime + d);
  for (const t of times) {
    const src = ctx.createBufferSource(), amp = ctx.createGain();
    src.buffer = buffer;
    amp.gain.value = 0.5;
    src.connect(amp).connect(target);
    src.start(t);
  }
  return times;
}

// Modo escucha: cada dos segundos entrega lo que oyó, ya analizado y con el instante en que terminó.
// Con genre sigue el ritmo en vivo; sin genre guarda la canción, y la analiza completa cuando whole() lo pide.
// output: nodo por donde sale el sonido de la app. onTick se llama seguido, también con la pantalla bloqueada.
export async function openLive(ctx, output, { genre, whole, playing, onHeard, onTick, onEnd }) {
  const input = await openInput(ctx, 2);
  output.connect(input.node, 0, 1);
  whistle(ctx, output);
  const reduceMic = createReducer(ctx.sampleRate), reduceOwn = createReducer(ctx.sampleRate);
  let mic = [], own = [], busy = false, first = true, open = true;
  input.stream.getTracks()[0].onended = () => open && onEnd();
  input.node.port.onmessage = async ({ data }) => {
    reduceMic(data.data, mic);
    reduceOwn(data.own, own);
    onTick?.();
    if (busy || mic.length < 2 * RATE) return;
    busy = true;
    const end = data.time + data.data.length / ctx.sampleRate;
    const message = { live: Float32Array.from(mic), own: Float32Array.from(own), first, genre, whole: whole?.(), playing: playing?.() };
    mic = []; own = []; first = false;
    try {
      const heard = await ask(message);
      if (open) onHeard(heard, end);
    } catch (error) {
      console.error(error);
      first = true;
    } finally {
      busy = false;
    }
  };
  return {
    // Olvida lo oído y empieza de cero.
    restart() { mic = []; own = []; first = true; },
    stop() {
      open = false;
      output.disconnect(input.node);
      input.close();
    },
  };
}
