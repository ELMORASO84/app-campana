// La app oye canciones hechas por ella misma, de las que se sabe dónde cae cada 1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RATE, SURE, analyze, analyzeAll, createReducer, rotate } from '../js/listen.js';
import { beatAt, extend, thin } from '../js/grid.js';
import { dance, noise, song } from './cancion.mjs';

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

test('sigue la velocidad del momento sin mover el 1', () => {
  const anchors = [{ t: 0, T: 0.33, beat: 0 }, { t: 2.64, T: 0.33, beat: 0 }];
  // Llega 40 ms tarde y con otro 1: se toma el tiempo, no el 1.
  const more = extend(anchors, { t: 5.32, T: 0.335, beat: 4 });
  assert.equal(more.length, 3);
  assert.ok(Math.abs(beatAt(more, 5.32)) < 0.01 && Math.abs(beatAt(more, 5.32 + 0.335) - 1) < 0.01);
  assert.equal(extend(anchors, { t: 5.32, T: 0.4, beat: 0 }), anchors);
});

test('en una canción guardada reconoce si es salsa, bachata o merengue', () => {
  const cases = { salsa: song({ index: 1, bpm: 180 }), bachata: dance('bachata', { bpm: 126 }), merengue: dance('merengue', { bpm: 150 }) };
  for (const [name, { signal, ones }] of Object.entries(cases)) {
    const { genre, all } = analyzeAll(signal);
    assert.equal(genre, name);
    const turn = name === 'salsa' ? 8 : 4;
    for (const t of ones) assert.ok(Math.abs(((beatAt(all[name].anchors, t) + turn / 2) % turn) - turn / 2) < 0.15, `${name} ${t}`);
    // Lo primero para probar, si se confundió, es cambiar el 1 por el 5.
    if (name !== 'salsa') assert.deepEqual(all[name].options.slice(0, 2), [0, 8]);
  }
});

test('si duda propone algo en vez de rendirse, pero no con el silencio', () => {
  const odd = analyzeAll(song({ only: ['congas'] }).signal);
  assert.ok(odd && odd.all[odd.genre].anchors.length > 5);
  assert.equal(analyzeAll(new Float32Array(RATE * 20)), null);
});
