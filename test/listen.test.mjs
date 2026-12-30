// La app oye canciones hechas por ella misma, de las que se sabe dónde cae cada 1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RATE, SURE, analyze, chirp, createReducer, findDelay, rotate } from '../js/listen.js';
import { beatAt, thin } from '../js/grid.js';
import { eventsAt } from '../js/patterns.js';
import { SONGS, SONG_SECTIONS, songEvents } from '../js/songs.js';
import { BASE_NOTE, renderSound } from '../js/synth.js';

function noise(seed) {
  let x = seed;
  return () => (x = (x * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
}

function song({ index = 0, bpm = 185, cycles = 12, drift = 0.02, only = null }) {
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
// Milisegundos entre cada 1 verdadero y el 1 que marcó la app.
const errors = (anchors, ones) => ones.map((t) => {
  const b = beatAt(anchors, t);
  return (((b + 4) % 8) - 4) * anchors[0].T * 1000;
});

for (const [index, bpm] of [[0, 160], [1, 185], [2, 212]]) {
  test(`encuentra la velocidad y el 1 a ${bpm} BPM`, () => {
    const { signal, ones } = song({ index, bpm });
    const found = analyze(signal);
    assert.ok(Math.abs(found.bpm / bpm - 1) < 0.03, `${found.bpm}`);
    for (const e of errors(thin(found.anchors), ones)) assert.ok(Math.abs(e) < 40, `${e} ms`);
    assert.ok(found.sure.uno > SURE.uno && found.sure.lado > SURE.lado, JSON.stringify(found.sure));
  });
}

test('avisa cuando no puede saber el lado de la clave', () => {
  const found = analyze(song({ only: ['congas', 'bajo'] }).signal);
  assert.ok(found.sure.lado < SURE.lado);
});

test('no inventa un ritmo donde no hay salsa', () => {
  const random = noise(9);
  assert.equal(analyze(new Float32Array(RATE * 20).map(() => random() - 0.5)), null);
  assert.equal(analyze(new Float32Array(RATE * 20)), null);
  const kick = new Float32Array(RATE * 25);
  for (let i = 0; i < 48; i++) for (let j = 0; j < 800; j++) kick[Math.floor(i * 0.5 * RATE) + j] += Math.sin(j * 0.05) * Math.exp(-j / 200);
  assert.equal(analyze(kick), null);
});

test('mide el retraso del celular con los silbidos, y dice cuando no los oye', () => {
  const rate = 24000, random = noise(3), wave = chirp(rate);
  const raw = new Float32Array(rate * 3).map(() => (random() - 0.5) * 0.3);
  assert.equal(findDelay(raw, rate, 10, [10.7, 11.15, 11.6]), null);
  for (const t of [0.7, 1.15, 1.6]) wave.forEach((x, i) => { raw[Math.round((t + 0.187) * rate) + i] += x * 0.15; });
  assert.ok(Math.abs(findDelay(raw, rate, 10, [10.7, 11.15, 11.6]) - 0.187) < 0.002);
});

test('reduce el sonido sin perder el tiempo entre pedazos', () => {
  const reduce = createReducer(48000), out = [];
  for (let i = 0; i < 100; i++) reduce(new Float32Array(2048).fill(1), out);
  assert.ok(Math.abs(out.length / RATE - (100 * 2048) / 48000) < 0.001);
  assert.ok(out.every((x) => x === 1));
});

test('guarda pocas anclas sin perder precisión, y rota en corcheas', () => {
  const anchors = Array.from({ length: 60 }, (_, i) => ({ t: 1 + i * 2.6 + (i > 30 ? (i - 30) * 0.05 : 0), T: 0.325, beat: i > 45 ? 4 : 0 }));
  const few = thin(anchors);
  assert.ok(few.length < 12, `${few.length}`);
  for (const a of anchors) {
    const d = ((beatAt(few, a.t + 0.001) - a.beat + 12) % 8) - 4;
    assert.ok(Math.abs(d) < 0.06, `${a.t} ${d}`);
  }
  assert.equal(((rotate(anchors, 2)[0].beat - anchors[0].beat) + 8) % 1, 0);
  assert.notEqual(rotate(anchors, 2)[0].beat, anchors[0].beat);
});
