import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { PATTERNS, eventsAt, lane } from '../js/patterns.js';
import { SOUND_NAMES, renderSound } from '../js/synth.js';
import { judgeEntry, judgeOnes, judgePattern } from '../js/judge.js';
import { VERSION } from '../js/version.js';

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const hits = (cells) => cells.flatMap((c, i) => (c ? [i] : []));

test('la clave cae en sus cinco golpes', () => {
  assert.deepEqual(hits(PATTERNS.clave['3-2']), [0, 3, 6, 10, 12]);
  assert.deepEqual(hits(PATTERNS.clave['2-3']), [2, 4, 8, 11, 14]);
});

test('la boca cae en 1, 3, 5 y 7 en ambos niveles', () => {
  for (const nivel of ['boca', 'completa']) {
    assert.deepEqual(lane('campana', { nivel }).flatMap((c, i) => (c === 'B' ? [i] : [])), [0, 4, 8, 12]);
  }
});

test('todo evento usa un sonido que existe y ningún sonido se satura', () => {
  const channels = ['clave', 'campana', 'congas', 'cascara', 'bongo', 'bajo', 'pulso'];
  for (let c = 0; c < 2; c++) for (let s = 0; s < 16; s++) {
    for (const e of eventsAt(c, s, channels)) assert.ok(SOUND_NAMES.includes(e.sound), e.sound);
  }
  for (const rate of [44100, 48000]) for (const name of SOUND_NAMES) {
    const data = renderSound(name, rate);
    assert.ok(data.every((v) => Number.isFinite(v) && Math.abs(v) <= 0.91), name);
  }
});

const sd = 0.3;
const steps = Array.from({ length: 64 }, (_, i) => ({ cycle: i >> 4, step: i % 16, time: 1 + i * sd }));

test('distingue el 1 del 5', () => {
  const taps = judgeOnes([steps[16].time + 0.03, steps[24].time], steps, sd);
  assert.deepEqual(taps.map((t) => [t.ok, t.beat]), [[true, 1], [false, 5]]);
});

test('clasifica la entrada', () => {
  const entry = steps[16].time;
  const kind = (t) => judgeEntry(t, steps, entry, sd).kind;
  assert.equal(kind(entry + 0.05), 'bien');
  assert.equal(kind(steps[14].time), 'antes');
  assert.equal(kind(steps[24].time), 'cruzado');
  assert.equal(kind(steps[32].time), 'tarde');
  assert.equal(kind(steps[18].time), 'fuera');
  assert.equal(kind(undefined), 'nada');
});

test('puntúa golpes, zonas y sobrantes', () => {
  const targets = [{ time: 1, zone: 'boca' }, { time: 2, zone: 'cuerpo' }, { time: 3, zone: 'boca' }];
  const r = judgePattern([{ time: 1.02, zone: 'boca' }, { time: 2, zone: 'boca' }, { time: 2.5, zone: 'boca' }], targets, sd);
  assert.deepEqual([r.good, r.total, r.extra], [1, 3, 1]);
});

test('la versión es la misma en los tres archivos', () => {
  assert.equal(JSON.parse(read('version.json')).version, VERSION);
  assert.match(read('service-worker.js'), new RegExp(`VERSION = '${VERSION.replaceAll('.', '\\.')}'`));
});

test('el service worker guarda todos los archivos de la app', () => {
  const sw = read('service-worker.js');
  const listed = [...sw.match(/FILES = \[([^\]]+)\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
  for (const f of listed) assert.ok(existsSync(new URL(`../${f}`, import.meta.url)), f);
  for (const f of readdirSync(new URL('../js', import.meta.url))) assert.ok(listed.includes(`js/${f}`), f);
});
