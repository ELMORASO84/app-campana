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

test('la boca cae en 1, 3, 5 y 7 en todas las formas', () => {
  for (const nivel of ['boca', 'completa', 'antigua']) for (const clave of ['2-3', '3-2']) {
    assert.deepEqual(lane('campana', { nivel, clave }).flatMap((c, i) => (c === 'B' ? [i] : [])), [0, 4, 8, 12]);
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

// ---- v1.1 ----
const { LESSONS, MODULES, ORDER, moduleGrade, pendingBefore } = await import('../js/lessons.js');
const { SONGS, SONG_SECTIONS, songEvents } = await import('../js/songs.js');
const grid = await import('../js/grid.js');

test('cada lección está en un módulo y existe', () => {
  assert.deepEqual([...ORDER].sort(), Object.keys(LESSONS).sort());
});

test('la nota decide si está listo para el módulo siguiente', () => {
  const [a, b] = MODULES;
  assert.equal(pendingBefore(0, {}), null);
  assert.equal(pendingBefore(1, {}), 0);
  const ok = Object.fromEntries(a.ids.map((id) => [id, 80]));
  assert.equal(pendingBefore(1, ok), null);
  assert.equal(pendingBefore(1, { ...ok, [a.ids[1]]: 30 }), 0);
  assert.equal(moduleGrade(a, { ...ok, [a.ids[1]]: 30 }).weakest, a.ids[1]);
  assert.equal(pendingBefore(2, { ...ok, [b.ids[0]]: 100 }), 1);
});

test('las canciones usan sonidos y notas válidas', () => {
  for (const song of SONGS) for (const section of SONG_SECTIONS) for (let c = 0; c < 2; c++) for (let s = 0; s < 16; s++) {
    for (const e of songEvents(song, c, s, section, {})) {
      assert.ok(SOUND_NAMES.includes(e.sound), e.sound);
      if (e.note !== undefined) assert.ok(e.note >= 28 && e.note <= 90, `${song.id} ${e.note}`);
    }
  }
});

const tapsAt = (t0, period, n, jitter = 0) => Array.from({ length: n }, (_, i) => t0 + i * period + (i % 2 ? jitter : -jitter));

test('el pulso marcado da la velocidad, a tiempo completo o a medio tiempo', () => {
  assert.ok(Math.abs(60 / grid.fitTaps(tapsAt(10, 60 / 180, 12, 0.02)).T - 180) < 2);
  assert.ok(Math.abs(60 / grid.fitTaps(tapsAt(10, 120 / 180, 12, 0.02)).T - 180) < 2);
  assert.equal(grid.fitTaps([1, 1.3, 2.2, 2.4, 3.9, 4, 5.5, 5.7]), null);
  assert.equal(grid.fitTaps([1, 2]), null);
});

test('las anclas corrigen una banda que acelera y el 1 se puede mover', () => {
  let a = grid.addAnchor([], { t: 10, T: 0.3333 });
  assert.equal(grid.beatAt(a, 10), 0);
  // 60 s después la banda va 0.1 s adelantada
  a = grid.addAnchor(a, { t: 10 + 180 * 0.3333 - 0.1, T: 0.332 });
  assert.equal(a[1].beat, 4); // 180 tiempos = 22 vueltas y 4
  assert.ok(Math.abs(grid.beatAt(a, a[1].t - 1e-6) - 4) < 0.01);
  const moved = grid.markOne([{ t: 10, T: 0.5, beat: 0 }], 11.02);
  assert.equal(Math.round(grid.beatAt(moved, 11)) % 8, 0);
  const seq = [];
  let t = 9.99;
  for (let i = 0; i < 17; i++) { const n = grid.nextStep([{ t: 10, T: 0.5, beat: 0 }], t); seq.push(n.step); t = n.time; }
  assert.deepEqual(seq, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 0]);
});

test('reconoce enlaces de YouTube y las marcas viajan en el enlace', () => {
  for (const url of ['https://youtu.be/abcdefghijk?si=x', 'https://www.youtube.com/watch?list=1&v=abcdefghijk', 'https://m.youtube.com/watch?v=abcdefghijk&t=3', 'mira https://youtube.com/shorts/abcdefghijk']) {
    assert.equal(grid.videoId(url), 'abcdefghijk', url);
  }
  assert.equal(grid.videoId('https://vimeo.com/1'), null);
  const song = { heard: true, genre: 'bachata', id: 'abcdefghijk', clave: '2-3', anchors: [{ t: 10.5, T: 0.33333, beat: 3 }], marks: [{ t: 60, coro: true }] };
  assert.deepEqual(grid.decodeSong(grid.encodeSong(song)), song);
  assert.equal(grid.decodeSong('basura'), null);
});

test('las marcas de coro', () => {
  let m = grid.addMark([], 30, true);
  m = grid.addMark(m, 60, false);
  assert.deepEqual([10, 40, 70].map((t) => grid.inChorus(m, t)), [false, true, false]);
});

test('el patrón actual tiene un grupo corto que abre el lado de dos', () => {
  const text = (clave) => lane('campana', { nivel: 'completa', clave }).map((c) => c ?? '.').join('');
  assert.equal(text('2-3'), 'B.c.B.ccB.ccB.cc');
  assert.equal(text('3-2'), 'B.ccB.ccB.c.B.cc');
});

test('el patrón sale de «boca, abajo, boca» y la vuelta, con su ritmo', async () => {
  const { phraseTimes } = await import('../js/lessons.js');
  const start = 'BcB', turn = 'ccBccBccBcB';
  const marks = lane('campana', { nivel: 'completa', clave: '2-3' });
  const played = phraseTimes(start + turn + turn).map((t, i) => [Math.round(t / 0.3), (start + turn + turn)[i]]);
  const expected = Array.from({ length: 48 }, (_, i) => [i, marks[i % 16]]).filter(([, m]) => m);
  assert.deepEqual(played, expected.slice(0, played.length));
});

test('el dibujo separa la entrada de la vuelta', async () => {
  const { splitPattern } = await import('../js/phrase.js');
  const show = (nivel, clave) => {
    const { entry, loop } = splitPattern(lane('campana', { nivel, clave }));
    const text = (g) => g.map((s) => s.mark).join('');
    return [text(entry), ...loop.map(text)];
  };
  assert.deepEqual(show('completa', '2-3'), ['BcB', 'ccB', 'ccB', 'ccB', 'cB']);
  assert.deepEqual(show('completa', '3-2'), ['BccBccBcB', 'ccB', 'ccB', 'ccB', 'cB']);
  assert.deepEqual(show('antigua', '2-3'), ['B', 'ccB', 'ccB', 'ccB', 'ccB']);
});

test('la canción se puede tocar entera o solo en el coro', async () => {
  const { songSections } = await import('../js/songs.js');
  const parts = (p) => songSections(p).map((s) => !!s.play);
  assert.deepEqual(parts('toda'), [false, true, true, true, true]);
  assert.deepEqual(parts('coro'), [false, false, true, false, true]);
});

test('la voz dice uno en el 1 y cinco en el 5, con la vocal a los 0,12 s', async () => {
  const { voiceAt } = await import('../js/engine.js');
  const said = Array.from({ length: 16 }, (_, s) => voiceAt(s)[0]?.sound ?? null);
  assert.deepEqual(said.flatMap((v, s) => (v ? [[s, v]] : [])), [[0, 'uno'], [8, 'cinco']]);
  for (const name of ['uno', 'cinco']) {
    const wav = readFileSync(new URL(`../audio/${name}.wav`, import.meta.url));
    const rate = wav.readUInt32LE(24), samples = new Int16Array(wav.buffer.slice(wav.byteOffset + 44, wav.byteOffset + wav.length));
    const loud = (from, to) => Math.sqrt(samples.slice(from * rate, to * rate).reduce((s, x) => s + x * x, 0) / ((to - from) * rate)) / 32768;
    assert.ok(loud(0.13, 0.17) > 0.3 && loud(0, 0.11) < 0.15, `${name} ${loud(0.13, 0.17)} ${loud(0, 0.11)}`);
  }
});

test('la velocidad de la campana cambia sin saltar en el momento del toque', () => {
  const anchors = [{ t: 2, T: 0.5, beat: 0 }, { t: 22, T: 0.5, beat: 0 }];
  const faster = grid.speedUp(anchors, 12.3, 1);
  assert.ok(Math.abs(grid.beatAt(faster, 12.3) - grid.beatAt(anchors, 12.3)) < 1e-6);
  assert.ok(Math.abs(60 / faster[0].T - 121) < 1e-6);
  const back = grid.speedUp(faster, 12.3, -1);
  back.forEach((a, i) => assert.ok(Math.abs(a.t - anchors[i].t) < 1e-6));
});

test('los adornos parten de la vuelta normal y caen de nuevo en el 1 con boca', async () => {
  const { ADORNOS, PATTERNS: P } = await import('../js/patterns.js');
  const base = P.campana.completa['2-3'];
  for (const [name, marks] of Object.entries(ADORNOS)) {
    assert.equal(marks.length, 16);
    assert.equal(marks[0], 'B');
    if (name !== 'mezcla') assert.deepEqual(marks.slice(0, 8), base.slice(0, 8), name);
    assert.notDeepEqual(marks, base);
    const { lap } = LESSONS[name].piece;
    assert.deepEqual([0, 1, 2, 3, 4].map((i) => lap(i) === marks), [false, false, false, true, false]);
  }
  const clave = P.clave['2-3'];
  for (let s = 8; s < 16; s++) assert.equal(ADORNOS.conclave[s] === 'B', clave[s] === 'x');
});

test('en las canciones se adorna una de cada cuatro vueltas, según la clave y el toque', async () => {
  const { adornoAt, nextAdorno, lane: bell } = await import('../js/patterns.js');
  for (const nivel of ['boca', 'completa', 'antigua']) {
    for (const clave of ['2-3', '3-2']) {
      const base = bell('campana', { nivel, clave });
      const names = new Set();
      for (let lap = -8; lap < 40; lap++) {
        const a = adornoAt(lap, { nivel, clave });
        assert.equal(!!a, ((lap % 4) + 4) % 4 === 3);
        if (!a) continue;
        names.add(a.name);
        const rest = 8 - a.half;
        // Solo cambia el compás que se dibuja.
        assert.deepEqual(a.marks.slice(rest, rest + 8), base.slice(rest, rest + 8), `${nivel} ${clave} ${a.name}`);
        assert.notDeepEqual(a.marks, base);
        assert.equal(a.marks[0], 'B');
        if (nivel === 'boca') assert.ok(!a.marks.includes('c'));
      }
      assert.equal(names.size, nivel === 'boca' ? 3 : 5);
    }
  }
  assert.equal(adornoAt(3, { nivel: 'bachata' }), null);
  assert.deepEqual([0, 1, 2, 3].map((l) => nextAdorno(l).phase), ['luego', 'luego', 'ya', 'ahora']);
});

test('la vuelta se cuenta igual aunque la canción tenga varias anclas o cambie de velocidad', () => {
  const anchors = [{ t: 1, T: 0.5, beat: 6 }, { t: 21, T: 0.4, beat: 6 }, { t: 37, T: 0.4, beat: 7 }];
  let { time, step } = grid.nextStep(anchors, 1);
  let lap = null;
  for (let i = 0; i < 300; i++) {
    const now = grid.lapAt(anchors, time);
    if (lap !== null && time < 36) assert.equal(now - lap, step === 0 ? 1 : 0, `${time}`);
    lap = now;
    ({ time, step } = grid.nextStep(anchors, time));
  }
  assert.ok(lap > 10);
});

test('en la vuelta adornada suenan los golpes del adorno', async () => {
  const { adornoAt } = await import('../js/patterns.js');
  const { marks } = adornoAt(3);
  const heard = Array.from({ length: 16 }, (_, s) => eventsAt(0, s, ['campana'], { nivel: 'completa', marks })[0]?.sound);
  assert.deepEqual(heard, marks.map((m) => ({ B: 'boca', c: 'cuerpo' })[m]));
});
