// Modo escucha: una salsa suena en el cuarto, la app toca encima y se oye a sí misma por el micrófono.
import test from 'node:test';
import assert from 'node:assert/strict';
import { RATE } from '../js/listen.js';
import { createFollower } from '../js/follow.js';
import { createLiveEar, createSongEar } from '../js/live-ear.js';
import { cancelEcho } from '../js/echo.js';
import { beatAt } from '../js/grid.js';
import { eventsAt } from '../js/patterns.js';
import { renderSound } from '../js/synth.js';
import { dance, noise, song } from './cancion.mjs';

const bell = Object.fromEntries(['boca', 'cuerpo'].map((n) => [n, renderSound(n, RATE)]));
const DELAY = 0.15; // entre que la app suena y su micrófono lo oye

// Devuelve los errores (ms) de cada 1 anunciado con anticipación, y lo que pasó en cada escucha.
function listen({ signal, ones }, { loud = 0, seconds = signal.length / RATE, ear = createLiveEar(), follower = createFollower(), genre = 'salsa' }) {
  const mic = new Float32Array(Math.ceil((seconds + 5) * RATE)), own = mic.slice();
  mic.set(signal.subarray(0, mic.length));
  const errors = [], news = [];
  const turn = genre === 'salsa' ? 8 : 4; // en los otros no se distingue el 1 del 5
  for (let now = 2; now <= seconds; now += 2) {
    const range = [Math.round((now - 2) * RATE), Math.round(now * RATE)];
    const heard = ear.push(mic.slice(...range), own.slice(...range));
    if (heard.found) heard.found.tail.t += now;
    news.push(follower.feed(heard.found, now));
    if (heard.delay !== null) assert.ok(Math.abs(heard.delay - DELAY) < 0.003, `retraso ${heard.delay}`);
    const { line } = follower;
    if (follower.quiet) continue;
    const from = now + 0.4, to = from + 2;
    for (const t of ones) if (t >= from && t < to) errors.push((((follower.beatAt(t) + turn / 2) % turn) - turn / 2) * line.T * 1000);
    for (let k = Math.ceil(2 * (line.beat + (from - line.t) / line.T)); ; k++) {
      const t = line.t + (k / 2 - line.beat) * line.T;
      if (t >= to) break;
      for (const e of eventsAt(0, ((k % 16) + 16) % 16, ['campana'], { nivel: 'completa', clave: '2-3' })) {
        const wave = bell[e.sound], p = Math.round(t * RATE), q = Math.round((t - DELAY) * RATE);
        // Un parlante pequeño deforma un poco, y el cuarto devuelve un rebote.
        wave.forEach((x, i) => {
          own[q + i] += x * e.gain;
          const y = Math.tanh(x * e.gain * 1.2) * loud;
          mic[p + i] += y;
          mic[p + i + 200] += y * 0.3;
        });
      }
    }
  }
  return { errors, news, ear, follower };
}
const near = (errors, limit) => errors.every((e) => Math.abs(e) < limit);

test('sigue una salsa en vivo y anuncia el 1 a tiempo, aunque se oiga a sí misma', () => {
  const heard = listen(song({ index: 1, bpm: 185, cycles: 16, drift: 0.04 }), { loud: 1 });
  assert.ok(heard.errors.length >= 8, `${heard.errors.length}`);
  assert.ok(near(heard.errors, 45), heard.errors.map(Math.round).join(' '));
});

test('si la canción se corre a la mitad, duda y se corrige sola', () => {
  const a = song({ index: 0, bpm: 180, cycles: 9, drift: 0 }), b = song({ index: 0, bpm: 180, cycles: 13, drift: 0 });
  // La segunda parte entra media vuelta y una corchea después de lo esperado.
  const cut = Math.round((a.ones[8] + 1.5) * RATE), skip = Math.round((b.ones[0] - 0.05) * RATE);
  const signal = new Float32Array(cut + b.signal.length - skip);
  signal.set(a.signal.subarray(0, cut));
  signal.set(b.signal.subarray(skip), cut);
  const ones = [...a.ones.slice(0, 9), ...b.ones.map((t) => t + (cut - skip) / RATE)];
  const { errors, news } = listen({ signal, ones }, {});
  assert.ok(news.includes('movido') || news.includes('perdido'), news.join(' '));
  assert.ok(near(errors.slice(-4), 45), errors.map(Math.round).join(' '));
});

test('si la música se acaba, deja de tocar aunque siga oyendo su campana', () => {
  const heard = listen(song({ index: 2, bpm: 190, cycles: 8 }), { loud: 1, seconds: 38 });
  assert.ok(heard.news.includes('encontrado'));
  assert.ok(heard.news.slice(-5).every((n) => n === 'perdido' || n === 'buscando'), heard.news.join(' '));
});

test('sin salsa no toca nada', () => {
  const random = noise(4);
  const { news } = listen({ signal: new Float32Array(RATE * 24).map(() => (random() - 0.5) * 0.3), ones: [] }, {});
  assert.ok(news.every((n) => n === 'buscando'), news.join(' '));
});

test('el 1 de la persona es una ayuda: se corrige si está mal, y se respeta si insiste', () => {
  const s = song({ index: 1, bpm: 185, cycles: 28, drift: 0 });
  const heard = listen(s, { seconds: 14 }), { follower } = heard;
  const off = (t) => Math.round((((follower.beatAt(t) + 4) % 8) - 4) * 2) / 2;
  follower.oneAt(s.ones[4] + 2 * follower.line.T);
  assert.equal(off(s.ones[5]), -2);
  const found = () => ({ sure: { uno: 2, lado: 1 }, tail: { t: s.ones[6], T: follower.line.T, beat: 0 } });
  const news = Array.from({ length: 6 }, () => follower.feed(found(), s.ones[6]));
  assert.equal(news.indexOf('movido'), 4, news.join(' '));
  assert.equal(off(s.ones[6]), 0);
  follower.oneAt(s.ones[6] + 2 * follower.line.T);
  for (let i = 0; i < 12; i++) assert.equal(follower.feed(found(), s.ones[6]), 'sigue');
  assert.equal(off(s.ones[6]), -2);
});

for (const genre of ['bachata', 'merengue']) {
  test(`sigue ${genre} en vivo`, () => {
    const heard = listen(dance(genre, { bpm: genre === 'bachata' ? 130 : 152 }), { ear: createLiveEar(genre), follower: createFollower(genre), genre });
    assert.ok(heard.errors.length >= 5, `${heard.errors.length} ${heard.news.join(' ')}`);
    assert.ok(near(heard.errors, 45), heard.errors.map(Math.round).join(' '));
  });
}

test('restar el eco no daña lo que no es suyo', () => {
  const random = noise(8), mic = new Float32Array(RATE * 3).map(() => random() - 0.5);
  const silent = cancelEcho(mic, new Float32Array(mic.length), 6000);
  assert.equal(silent.delay, null);
  const own = mic.map((_, i) => (Math.sin((i + 1) * 12.9898) * 43758.5453) % 1);
  assert.equal(cancelEcho(mic, own, 6000).delay, null); // sonaron cosas, pero con audífonos no se oyen
});

test('aprende una canción completa mientras toca encima, y mejora lo que sabía', () => {
  const { signal, ones } = song({ index: 0, bpm: 176, cycles: 16, drift: 0.05 });
  const ear = createSongEar(), own = new Float32Array(signal.length), mic = Float32Array.from(signal);
  // La app suena encima desde la mitad.
  ones.slice(8).forEach((t) => bell.boca.forEach((x, i) => {
    const p = Math.round(t * RATE) + i;
    if (p < mic.length) { mic[p] += x; own[p - Math.round(DELAY * RATE)] += x; }
  }));
  const error = (found, end) => Math.max(...ones.map((t) => Math.abs((((beatAt(found.anchors, t - end) + 4) % 8) - 4) * 340)));
  let early, late, delay = null;
  const size = 2 * RATE, chunks = Math.floor(mic.length / size);
  for (let i = 0; i < chunks; i++) {
    const heard = ear.push(mic.slice(i * size, (i + 1) * size), own.slice(i * size, (i + 1) * size), i === 11 || i === chunks - 1);
    delay = heard.delay ?? delay;
    if (i === 11) early = error(heard.found.all.salsa, 2 * (i + 1));
    if (i === chunks - 1) late = error(heard.found.all.salsa, 2 * (i + 1));
  }
  assert.ok(Math.abs(delay - DELAY) < 0.003);
  assert.ok(late < 40 && late < early, `${early} ${late}`);
});
