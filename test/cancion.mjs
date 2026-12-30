// Canciones de prueba con la posición exacta de cada 1.
import { RATE } from '../js/listen.js';
import { eventsAt } from '../js/patterns.js';
import { SONGS, SONG_SECTIONS, songEvents } from '../js/songs.js';
import { BASE_NOTE, renderSound } from '../js/synth.js';

export function noise(seed) {
  let x = seed;
  return () => (x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

export function song({ index = 0, bpm = 185, cycles = 12, drift = 0.02, only = null }) {
  const random = noise(index * 77 + 5), events = [], ones = [], cache = {};
  let t = 0.7;
  for (let c = 0; c < cycles; c++) {
    ones.push(t);
    const section = SONG_SECTIONS[c % 8 < 4 ? 1 : 2];
    for (let s = 0; s < 16; s++) {
      const now = [...songEvents(SONGS[index], c, s, section, {}),
        ...(section.name === 'Coro' ? eventsAt(c, s, ['campana'], { nivel: 'completa', clave: '2-3' }) : [])];
      for (const e of now) if (!only || only.includes(e.channel)) events.push([t + (random() - 0.5) * 0.014, e]);
      t += 30 / (bpm * (1 + (drift * c) / cycles));
    }
  }
  const signal = new Float32Array(Math.ceil((t + 1) * RATE)).map(() => (random() - 0.5) * 0.04);
  for (const [at, e] of events) {
    const step = 4 * (e.note === undefined ? 1 : 2 ** ((e.note - BASE_NOTE[e.sound]) / 12));
    const wave = (cache[`${e.sound}${e.note}`] ??= ((full) => Float32Array.from({ length: Math.floor(full.length / step) - 1 }, (_, i) => {
      const from = Math.floor(i * step), n = Math.max(1, Math.floor(step));
      let sum = 0;
      for (let j = 0; j < n; j++) sum += full[from + j];
      return sum / n;
    }))(renderSound(e.sound, 4 * RATE)));
    const p = Math.round(at * RATE);
    for (let i = 0; i < wave.length && p + i < signal.length; i++) signal[p + i] += wave[i] * e.gain * 0.5;
  }
  return { signal, ones };
}
