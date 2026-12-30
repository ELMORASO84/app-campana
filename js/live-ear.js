// Oído del modo escucha: guarda los últimos segundos, sin el sonido de la propia app, y los analiza.
import { RATE, analyze, analyzeAll } from './listen.js';
import { cancelEcho } from './echo.js';

const WINDOW = 16 * RATE; // lo que se analiza
const BLOCK = 6 * RATE;   // lo que se usa para aprender cómo suena la app en el micrófono
const MAX_DELAY = Math.round(0.6 * RATE);

const last = (a, n) => (a.length > n ? a.slice(a.length - n) : a);
const join = (a, b) => { const c = new Float32Array(a.length + b.length); c.set(a); c.set(b, a.length); return c; };

const loudness = (a) => Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);

export function createLiveEar(genre = 'salsa') {
  let mic = new Float32Array(0), own = new Float32Array(0), clean = new Float32Array(0), top = 0;
  return {
    // Pedazo nuevo del micrófono y de lo que sonó la app, del mismo largo.
    // found.tail queda en segundos contados desde el final de lo oído (negativos).
    push(newMic, newOwn) {
      mic = last(join(mic, newMic), BLOCK);
      own = last(join(own, newOwn), BLOCK);
      const echo = cancelEcho(mic, own, MAX_DELAY);
      const fresh = last(echo.signal, newMic.length);
      clean = last(join(clean, fresh), WINDOW);
      const level = loudness(fresh);
      // Si la música se apagó no hay nada que seguir: queda ruido, o los restos de la propia app.
      const alone = echo.delay !== null && level < 0.3 * loudness(newMic) && level < 0.3 * top;
      const quiet = level < 0.0006 || level < top * 0.06 || alone;
      if (!quiet) top = Math.max(level, top * 0.97);
      const found = quiet ? null : analyze(clean, genre);
      const end = clean.length / RATE;
      return {
        level, quiet,
        delay: echo.delay === null ? null : echo.delay / RATE,
        found: found && { sure: found.sure, tail: { ...found.tail, t: found.tail.t - end } },
      };
    },
  };
}

// Oído para aprender una canción completa: guarda todo lo que ha sonado, sin el sonido de la app.
export function createSongEar() {
  let mic = new Float32Array(0), own = new Float32Array(0);
  let recent = new Float32Array(0);
  const parts = [];
  return {
    push(newMic, newOwn, whole, genre) {
      mic = last(join(mic, newMic), BLOCK);
      own = last(join(own, newOwn), BLOCK);
      const echo = cancelEcho(mic, own, MAX_DELAY);
      const fresh = last(echo.signal, newMic.length);
      parts.push(fresh);
      const level = loudness(fresh);
      const alone = echo.delay !== null && level < 0.3 * loudness(newMic);
      recent = last(join(recent, fresh), WINDOW);
      let found = null, tail = null;
      if (!whole) {
        // Entre un análisis completo y otro, solo la velocidad del momento.
        tail = alone ? null : analyze(recent, genre)?.tail ?? null;
        if (tail) tail.t -= recent.length / RATE;
      } else {
        const all = new Float32Array(parts.reduce((n, a) => n + a.length, 0));
        let p = 0;
        for (const a of parts) { all.set(a, p); p += a.length; }
        found = analyzeAll(all);
        const end = all.length / RATE;
        for (const one of Object.values(found?.all ?? {})) {
          if (!one) continue;
          // Se termina con la velocidad más reciente, para adivinar mejor lo que viene.
          one.anchors = [...one.anchors.filter((a) => a.t < one.tail.t - 4 * a.T), one.tail]
            .map((a) => ({ ...a, t: a.t - end })); // contados desde el final de lo oído
        }
      }
      return { level, alone, found, tail, delay: echo.delay === null ? null : echo.delay / RATE };
    },
  };
}
