import { Engine } from './engine.js';
import { eventsAt, lane, nextAdorno } from './patterns.js';
import { LESSONS, MODULES, ORDER, PASS, createActivity, moduleGrade, pendingBefore } from './lessons.js';
import { SONGS, songEvents, songSections } from './songs.js';
import { median, nearest } from './judge.js';
import { perform } from './perform.js';
import { createPhrase } from './phrase.js';
import { createTabs } from './tabs.js';
import { createAdorno } from './adorno.js';
import { bellLabel, createTimeline } from './timeline.js';
import { fileId, isFileId, putFile } from './files.js';
import { createLive } from './live.js';
import { createVideo } from './video.js';
import { initUpdates } from './updates.js';

const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const PREFS = 'campana:prefs';
const SCORES = 'campana:notas';

const INSTRUMENTS = [
  ['campana', 'Campana', 'La que estás aprendiendo'],
  ['clave', 'Clave', 'La llave de todo el ritmo'],
  ['pulso', 'Pulso', 'Clic, más agudo en el 1'],
  ['congas', 'Congas', 'Acompañamiento'],
  ['cascara', 'Cáscara', 'Acompañamiento, timbales'],
  ['bajo', 'Bajo', 'Acompañamiento'],
];
const ALL = INSTRUMENTS.map(([id]) => id);
const BAND = ['congas', 'bajo'];

const IDEAS = [
  'El Preso, Fruko y sus Tesos', 'Rebelión, Joe Arroyo', 'Cali Pachanguero, Grupo Niche',
  'Llorarás, Oscar D’León', 'Quimbara, Celia Cruz', 'Oye cómo va, Tito Puente',
];

const load = (key, fallback) => {
  try { return Object.assign(fallback, JSON.parse(localStorage.getItem(key))); } catch { return fallback; }
};
const write = (key, value) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* modo privado */ }
};
const prefs = load(PREFS, {
  bpm: 70, clave: '2-3', nivel: 'boca', parte: 'toda', auto: false, offset: 0,
  mute: { clave: true, congas: true, cascara: true, bajo: true }, solo: {},
});
const scores = load(SCORES, {});
const save = () => write(PREFS, prefs);

const engine = new Engine();
engine.offset = prefs.offset;

const UNDO = 7000; // milisegundos para arrepentirse de eliminar
let toastTimer;
function toast(text, undo) {
  $('toast-text').textContent = text;
  $('toast-undo').hidden = !undo;
  $('toast-undo').onclick = () => { $('toast').hidden = true; undo(); };
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, undo ? UNDO : 2600);
}

// ---- Mezcla de Practicar ----
const audible = (id) => (Object.values(prefs.solo).some(Boolean) ? !!prefs.solo[id] : !prefs.mute[id]);
const labMix = () => Object.fromEntries(ALL.map((id) => [id, audible(id) ? 1 : 0]));
const mixButtons = [];

function buildMixer() {
  for (const [id, name, hint] of INSTRUMENTS) {
    const row = make('div', {}, make('span', { textContent: name }, make('small', { textContent: hint })));
    for (const [cls, key, label] of [['m', 'mute', 'Silenciar'], ['s', 'solo', 'Solo']]) {
      const button = make('button', { type: 'button', className: cls, textContent: label });
      button.setAttribute('aria-label', `${label} ${name}`);
      button.onclick = () => { prefs[key][id] = !prefs[key][id]; mixChanged(); };
      mixButtons.push(() => button.setAttribute('aria-pressed', !!prefs[key][id]));
      row.append(button);
    }
    $('mixer').append(row);
  }
}
function mixChanged() {
  save();
  if (view === 'practicar') engine.setMix(labMix());
  mixButtons.forEach((f) => f());
  $('band').checked = BAND.every((id) => !prefs.mute[id]);
  drawLab();
}
$('band').onchange = (e) => {
  for (const id of BAND) prefs.mute[id] = !e.target.checked;
  mixChanged();
};

// ---- Compás y campana en pantalla ----
const labLine = createTimeline($('timeline'));
const gameLine = createTimeline($('g-timeline'));
const labPhrase = createPhrase($('phrase'));
const gamePhrase = createPhrase($('g-phrase'));
function drawLab() {
  const rows = [{ name: 'Campana', marks: lane('campana', prefs), off: !audible('campana') }];
  for (const [id, name] of [['clave', 'Clave'], ['congas', 'Congas'], ['cascara', 'Cáscara'], ['bajo', 'Bajo']]) {
    if (audible(id)) rows.push({ name, marks: lane(id, prefs) });
  }
  const bell = lane('campana', prefs);
  labLine.draw(rows, bellLabel(bell));
  labPhrase.draw(prefs.nivel === 'boca' ? null : bell);
  // Con la campana sola basta el dibujo por partes; los 8 tiempos aparecen al sumar instrumentos.
  $('timeline').hidden = prefs.nivel !== 'boca' && rows.length === 1;
}
// playing: false mientras la campana descansa (verso o conteo)
function showStep(step, playing = true) {
  labLine.show(step);
  gameLine.show(step);
  for (const phrase of [labPhrase, gamePhrase]) {
    if (step < 0 || !playing) phrase.reset();
    else phrase.show(step);
  }
  $('count').textContent = Math.floor(Math.max(0, step) / 2) + 1;
  $('count').parentElement.classList.toggle('y', step % 2 === 1);
}

const flashes = {};
function flash(zone) {
  const pad = $(`pad-${zone}`);
  pad.classList.add('on');
  clearTimeout(flashes[zone]);
  flashes[zone] = setTimeout(() => pad.classList.remove('on'), 130);
}

let activity = null;
async function strike(zone, event) {
  flash(zone);
  await engine.unlock();
  engine.hit(zone);
  if (running) activity?.hit?.(zone, engine.heardAt(event));
}
for (const zone of ['boca', 'cuerpo']) {
  const pad = $(`pad-${zone}`);
  pad.addEventListener('pointerdown', (e) => strike(zone, e));
  pad.addEventListener('keydown', (e) => {
    if (e.repeat || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    strike(zone, e);
  });
}

// ---- Arrancar y parar ----
let running = false;
let wakeLock;
let session = 0;
function setRunning(on) {
  running = on;
  $('play').classList.toggle('playing', on);
  $('play').setAttribute('aria-label', on ? 'Parar' : 'Tocar');
  $('g-start').textContent = on ? 'Parar' : 'Empezar';
  $('jugar').classList.toggle('sonando', on);
  document.querySelectorAll('[name=g-nivel], [name=g-parte], #g-guide, #g-adornos').forEach((node) => { node.disabled = on; });
  const mine = ++session;
  wakeLock?.release().catch(() => {});
  wakeLock = null;
  if (on) {
    navigator.wakeLock?.request('screen').then((lock) => {
      if (mine === session) wakeLock = lock;
      else lock.release();
    }).catch(() => {});
  }
}

function stop() {
  engine.stop();
  activity?.stop?.();
  activity = null;
  setRunning(false);
  showStep(-1);
}

async function run(starter) {
  stop();
  setRunning(true);
  try {
    await starter();
  } catch (error) {
    console.error(error);
    stop();
  }
}

function startLab() {
  engine.setMix(labMix());
  return engine.start({
    source(cycle, step) {
      if (step === 0 && cycle > 0 && cycle % 4 === 0 && prefs.auto) setBpm(engine.bpm + 5);
      return eventsAt(cycle, step, ALL, prefs);
    },
    onStep({ step }) {
      showStep(step);
      const mark = lane('campana', prefs)[step];
      if (mark && audible('campana')) flash(mark === 'B' ? 'boca' : 'cuerpo');
    },
  });
}

// La velocidad de Practicar se recuerda; la de cada lección empieza en la suya.
function setBpm(value) {
  engine.bpm = Math.min(220, Math.max(50, Math.round(value)));
  $('bpm').value = $('bpm-out').textContent = engine.bpm;
  if (view === 'practicar') { prefs.bpm = engine.bpm; save(); }
}

// ---- Módulos y notas ----
const gradeClass = (n) => (n === undefined ? '' : n >= PASS ? 'ok' : 'low');
const gradeTag = (n) => make('b', { textContent: n ?? '–', className: gradeClass(n) });
const moduleOf = (id) => MODULES.findIndex((m) => m.ids.includes(id));

// Lo que conviene hacer ahora: la primera lección sin aprobar del primer módulo pendiente.
function nextLesson() {
  const pending = pendingBefore(MODULES.length, scores);
  if (pending === null) return null;
  const module = MODULES[pending];
  return module.ids.find((id) => scores[id] === undefined) ?? moduleGrade(module, scores).weakest;
}

function renderPath() {
  const id = nextLesson();
  const hero = $('next-up');
  if (id) {
    const lesson = LESSONS[id];
    const fresh = !Object.keys(scores).length;
    hero.replaceChildren(
      make('small', { textContent: fresh ? 'Empieza aquí, desde cero' : scores[id] === undefined ? 'Sigue con' : 'Para reforzar' }),
      make('h2', { textContent: lesson.title }),
      make('p', { textContent: `Módulo ${moduleOf(id) + 1}: ${MODULES[moduleOf(id)].name}` }),
      make('a', { href: `#aprender/${id}`, textContent: 'Empezar' }),
    );
  } else {
    hero.replaceChildren(
      make('h2', { textContent: `¡Aprobaste los ${MODULES.length} módulos!` }),
      make('p', { textContent: 'Ahora toca encima de canciones de verdad.' }),
      make('a', { href: '#canciones', textContent: 'Ir a Canciones' }),
    );
  }
  $('path').replaceChildren(...MODULES.map((module, i) => {
    const g = moduleGrade(module, scores);
    const note = g.passed ? 'Aprobado' : g.complete ? 'Toca reforzar' : `${g.done} de ${module.ids.length} lecciones`;
    return make('a', { className: `mod ${g.passed ? 'ok' : ''}`, href: `#aprender/modulo-${i + 1}` },
      make('i', { textContent: i + 1 }),
      make('span', { textContent: module.name }, make('small', { textContent: note })),
      gradeTag(g.done ? g.grade : undefined));
  }));
}

function reinforceBox(target, message) {
  const pending = pendingBefore(target, scores);
  if (pending === null) return null;
  const module = MODULES[pending];
  const g = moduleGrade(module, scores);
  const lesson = module.ids.find((id) => scores[id] === undefined) ?? g.weakest;
  const why = g.complete
    ? `Tu nota en el módulo ${pending + 1} es ${g.grade} y necesitas ${PASS}.`
    : `Te faltan lecciones del módulo ${pending + 1}, «${module.name}».`;
  return make('div', { className: 'warn' },
    make('p', {}, make('strong', { textContent: message }), ` ${why}`),
    make('a', { href: `#aprender/${lesson}`, textContent: `Reforzar: ${LESSONS[lesson].title}` }));
}

function renderModule(index) {
  const module = MODULES[index];
  const g = moduleGrade(module, scores);
  const warn = reinforceBox(index, 'Todavía no estás listo para este módulo.');
  $('modulo').replaceChildren(
    make('a', { className: 'back', href: '#aprender', textContent: 'Módulos' }),
    make('h2', { textContent: `${index + 1}. ${module.name}` }),
    make('p', { textContent: g.passed ? `Aprobado con ${g.grade} de 100.` : `Para aprobar necesitas ${PASS} de 100 en promedio.${g.done ? ` Vas en ${g.grade}.` : ''}` }),
    ...(module.about ? [make('div', { className: 'about', innerHTML: $(module.about).innerHTML })] : []),
    ...(warn ? [warn, make('p', { className: 'fine', textContent: 'Puedes mirar y probar las lecciones, pero te van a costar más.' })] : []),
    make('div', { className: 'list' }, ...module.ids.map((id) => make('a', { href: `#aprender/${id}` },
      make('span', { textContent: LESSONS[id].title }, make('small', { textContent: scores[id] === undefined ? 'Sin hacer' : 'Tu mejor nota' })),
      gradeTag(scores[id])))),
  );
}

// ---- Pantalla de ejercicio (lecciones y canciones de la app) ----
let game = null; // { kind: 'lesson' | 'song', id, lesson | song }

const status = (text, cue = false) => {
  if ($('g-status').textContent !== text) $('g-status').textContent = text;
  $('g-status').classList.toggle('cue', cue);
};
const hideCount = (hidden) => {
  $('stage').classList.toggle('sin-cuenta', hidden);
  const parts = !!game && !game.lesson?.piece?.lap && !!gameNivel() && gameNivel() !== 'boca';
  $('g-timeline').hidden = hidden || parts || game?.timeline === false;
};

function choices(options, { onPick, onReplay, onNext, reveal } = {}) {
  const nodes = options.map((option) => {
    const button = make('button', { type: 'button', textContent: option.name }, make('small', { textContent: option.hint }));
    if (reveal) {
      button.disabled = true;
      if (option === reveal.answer) button.className = 'right';
      else if (option === reveal.option) button.className = 'wrong';
    } else button.onclick = () => onPick(option);
    return button;
  });
  if (onReplay) nodes.push(make('button', { type: 'button', className: 'wide', textContent: 'Oír otra vez', onclick: onReplay }));
  if (onNext) nodes.push(make('button', { type: 'button', className: 'wide next', textContent: 'Seguir', onclick: onNext }));
  $('g-choices').replaceChildren(...nodes);
  $('g-choices').hidden = false;
}

function finish({ title, lines, taps, score = null, delayHint }) {
  const { kind, id } = game;
  stop();
  prepareGame();
  const box = $('g-result');
  const actions = make('div', { className: 'actions' });
  const again = make('button', { type: 'button', textContent: 'Repetir', onclick: startGame });
  box.replaceChildren(make('h3', { textContent: title }));
  if (kind === 'lesson' && score !== null) {
    const index = moduleOf(id);
    const before = moduleGrade(MODULES[index], scores);
    scores[id] = Math.max(scores[id] ?? 0, score);
    write(SCORES, scores);
    const after = moduleGrade(MODULES[index], scores);
    const passed = score >= PASS;
    box.prepend(make('p', { className: 'grade' }, make('b', { textContent: score }), `de 100. ${passed ? 'Aprobado' : `Necesitas ${PASS}`}`));
    if (after.passed && !before.passed) lines = [...lines, `¡Aprobaste el módulo ${index + 1} con ${after.grade}!`];
    const next = ORDER[ORDER.indexOf(id) + 1];
    const forward = next && make('a', { href: `#aprender/${next}`, textContent: `Siguiente: ${LESSONS[next].title}` });
    const pending = pendingBefore(index, scores);
    if (passed) {
      if (moduleOf(next) !== index && next && !after.passed) {
        const weak = LESSONS[after.weakest];
        lines = [...lines, `Para pasar al módulo ${index + 2} te falta subir la nota de este.`];
        actions.append(make('a', { href: `#aprender/${after.weakest}`, textContent: `Reforzar: ${weak.title}` }), again);
      } else actions.append(forward || make('a', { href: '#canciones', textContent: 'Ir a Canciones' }), again);
    } else {
      actions.append(again);
      // Con nota baja se manda a reforzar lo anterior: lo pendiente o, si todo está aprobado, lo más flojo.
      const back = pending ?? (index > 0 && score < 50 ? index - 1 : null);
      if (back !== null) {
        const g = moduleGrade(MODULES[back], scores);
        const weak = MODULES[back].ids.find((x) => scores[x] === undefined) ?? g.weakest;
        lines = [...lines, `Aún no estás listo para este ejercicio. Refuerza primero el módulo ${back + 1}, «${MODULES[back].name}».`];
        actions.prepend(make('a', { href: `#aprender/${weak}`, textContent: `Reforzar: ${LESSONS[weak].title}` }));
      }
    }
  } else actions.append(again);
  if (taps) {
    box.append(make('p', { textContent: 'Tocaste en estos tiempos:' }),
      make('ul', { className: 'taps' }, ...taps.map((t) => make('li', { textContent: t.beat, className: t.ok ? 'ok' : '' }))));
  }
  for (const line of lines) box.append(make('p', { textContent: line }));
  box.append(actions);
  box.hidden = false;
  $('g-delay').hidden = !(delayHint || taps || (game.type === 'perform' && score !== null && score < PASS));
  status('');
  $('g-status').hidden = true;
  box.scrollIntoView({ block: 'center' });
}

// Lecciones de adornos: la vuelta normal y la adornada, una debajo de la otra.
let lap = null;
function showLap(turn) {
  if (turn === lap) return;
  lap = turn;
  const { lap: at, fill } = game.lesson.piece;
  const rows = [{ name: 'Vuelta', marks: at(0), off: turn === true }];
  if (fill) rows.push({ name: 'Adorno', marks: fill, off: turn === false });
  gameLine.draw(rows, `${bellLabel(at(0))}${fill ? `. Adorno: ${bellLabel(fill)}` : ''}`);
}
createTabs($('g-tabs'));
const gameAdorno = createAdorno($('g-adorno'));
// El dibujo de la vuelta normal se apaga mientras suena un adorno.
function adorno(next, step) {
  gameAdorno.show(next, step);
  $('g-phrase').classList.toggle('descansa', next?.phase === 'ahora');
  $('g-timeline').classList.toggle('descansa', next?.phase === 'ahora');
}
const ui = { status, showStep, showLap, adorno, flash, hideCount, choices, finish };
const isEar = () => game.type === 'quiz' || game.type === 'echo';
const gameNivel = () => (game.kind === 'song' ? prefs.nivel : game.lesson.piece?.nivel);

function prepareGame() {
  $('g-result').hidden = true;
  $('g-status').hidden = false;
  $('g-choices').hidden = true;
  $('g-start').hidden = !isEar();
  $('stage-jugar').hidden = game.type === 'quiz';
  $('g-delay').hidden = true;
  const nivel = gameNivel();
  adorno(game.kind === 'song' && prefs.adornos ? nextAdorno(0, { nivel }) : null);
  game.timeline = !!nivel || !!game.lesson?.help || game.type === 'pulse';
  const everyBeat = Array.from({ length: 16 }, (_, i) => (i % 2 ? null : 'B'));
  const onlyOne = Array.from({ length: 16 }, (_, i) => (i ? null : 'B'));
  const marks = nivel ? lane('campana', { nivel }) : game.type === 'pulse' ? everyBeat : onlyOne;
  const laps = !!game.lesson?.piece?.lap;
  gamePhrase.draw(nivel && nivel !== 'boca' && !laps ? marks : null);
  lap = undefined;
  if (laps) showLap(null);
  else if (game.timeline) gameLine.draw([{ name: 'Campana', marks }], bellLabel(marks));
  hideCount(isEar() || (game.type === 'one' && !game.lesson.help));
  if (game.type === 'quiz') {
    status('Oye cada tarjeta las veces que quieras');
    createActivity(game.lesson, { engine, ui }).intro();
  } else status(game.type === 'echo' ? 'Toca «Empezar» y escucha' : 'Toca ▶ para empezar');
}

const songText = () => (prefs.parte === 'coro'
  ? 'En el verso la campana descansa. Cuatro clics te avisan y entras en el coro.'
  : 'Suena una introducción corta. Cuatro clics te avisan y tocas hasta el final.');

function openGame(next) {
  game = next;
  const { kind } = game;
  $('g-title').textContent = kind === 'song' ? game.song.name : game.lesson.title;
  $('g-text').textContent = kind === 'song' ? songText() : game.lesson.text;
  $('back').textContent = kind === 'song' ? 'Canciones' : `Módulo ${moduleOf(game.id) + 1}`;
  $('back').href = kind === 'song' ? '#canciones' : `#aprender/modulo-${moduleOf(game.id) + 1}`;
  $('g-options').hidden = kind !== 'song';
  document.querySelectorAll('[name=g-parte]').forEach((i) => { i.checked = i.value === prefs.parte; });
  $('g-guide-row').hidden = game.type !== 'perform';
  $('g-guide').checked = kind === 'song';
  $('g-adornos').checked = !!prefs.adornos;
  $('g-voice').checked = !!prefs.voz;
  document.querySelectorAll('[name=g-nivel]').forEach((i) => { i.checked = i.value === prefs.nivel; });
  prepareGame();
  setBpm(kind === 'song' ? game.song.bpm : game.lesson.bpm ?? 90);
}

function startGame() {
  return run(() => {
    prepareGame();
    applyVolumes();
    if (game.type === 'perform') {
      const piece = game.kind === 'song'
        ? { nivel: prefs.nivel, sections: songSections(prefs.parte), source: (c, s, section) => songEvents(game.song, c, s, section, {}), voice: () => prefs.voz, adornos: !!prefs.adornos }
        : game.lesson.piece;
      activity = perform({ engine, ui, piece, guide: $('g-guide').checked, finish });
    } else activity = createActivity(game.lesson, { engine, ui });
    $('g-status').scrollIntoView({ block: 'nearest' });
    return activity.start();
  });
}
$('g-start').onclick = () => {
  if (!running) { startGame(); return; }
  stop();
  prepareGame();
};
document.querySelectorAll('[name=g-nivel]').forEach((input) => {
  input.onchange = () => { setNivel(input.value); prepareGame(); };
});

document.querySelectorAll('[name=g-parte]').forEach((input) => {
  input.onchange = () => { prefs.parte = input.value; save(); $('g-text').textContent = songText(); prepareGame(); };
});

// Diez toques sobre un clic constante para medir cuánto tarda el sonido en este equipo.
$('calibrate').onclick = () => run(() => {
  const TOTAL = 10;
  const hits = [];
  prepareGame();
  $('stage-jugar').hidden = false;
  hideCount(true);
  engine.setMix({});
  setBpm(100);
  status(`Toca la campana con cada clic. Faltan ${TOTAL}`, true);
  $('g-status').scrollIntoView({ block: 'center' });
  activity = {
    hit(zone, time) {
      hits.push(time);
      if (hits.length < TOTAL) { status(`Toca la campana con cada clic. Faltan ${TOTAL - hits.length}`, true); return; }
      const clicks = engine.log.filter((s) => s.step % 4 === 0);
      // Los dos primeros toques son para tomar el pulso.
      const errors = hits.slice(2).map((t) => nearest(t, clicks).error + engine.offset);
      const mid = median(errors);
      const spread = median(errors.map((e) => Math.abs(e - mid)));
      const bad = spread > 0.06 || Math.abs(mid) > 0.4;
      if (!bad) { prefs.offset = engine.offset = mid; save(); }
      stop();
      openGame(game);
      toast(bad ? 'Los toques salieron disparejos. Repite el ajuste con calma.' : 'Listo: la app quedó ajustada a tu celular.');
    },
  };
  return engine.start({ source: (c, s) => (s % 4 === 0 ? [{ channel: 'pulso', sound: 'pulsoFuerte', gain: 1 }] : []) });
});

// ---- Canciones ----
// ---- Volumen de la canción (0 a 100 %) y de la campana (hasta el doble) ----
const volume = (name) => (prefs[`vol_${name}`] ?? 100) / 100;
function applyVolumes() {
  const bell = { campana: volume('campana'), toque: volume('campana') };
  if (view === 'practicar') engine.setMix(labMix());
  else if (view === 'video' || view === 'vivo') engine.setMix(bell);
  else if (view === 'jugar' && game?.kind === 'song') {
    const band = Object.fromEntries(['clave', 'congas', 'cascara', 'bongo', 'bajo', 'piano', 'melodia'].map((id) => [id, volume('cancion')]));
    engine.setMix({ ...band, ...bell });
  } else engine.setMix({});
  video.setVolume(volume('cancion'));
}
function drawVolumes() {
  document.querySelectorAll('[data-vol]').forEach((i) => {
    i.value = volume(i.dataset.vol) * 100;
    i.parentElement.querySelector('output').textContent = `${i.value} %`;
  });
}
document.querySelectorAll('[data-vol]').forEach((i) => {
  i.oninput = () => { prefs[`vol_${i.dataset.vol}`] = +i.value; save(); drawVolumes(); applyVolumes(); };
});
drawVolumes();

const tools = { applyVolumes, $, engine, prefs: new Proxy(prefs, { set(t, k, v) { t[k] = v; save(); return true; } }), toast, setNivel: (v) => setNivel(v) };
const video = createVideo(tools);
const live = createLive(tools);

const TRASH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/></svg>';
$('g-adornos').onchange = (e) => { prefs.adornos = e.target.checked; save(); prepareGame(); };
$('g-voice').onchange = (e) => { prefs.voz = e.target.checked; save(); };
function removeSong(id) {
  const back = video.remove(id);
  if (!back) return;
  renderSongs();
  // El archivo se borra cuando ya no se puede deshacer.
  setTimeout(() => video.cleanFile(id), UNDO + 500);
  toast('Canción eliminada', () => { back(); renderSongs(); });
}
function renderSongs() {
  $('song-list').replaceChildren(...SONGS.map((song) => make('a', { href: `#canciones/${song.id}` },
    make('span', { textContent: song.name }, make('small', { textContent: `${song.speed}, ${song.bpm} BPM` })))));
  $('mine').hidden = !video.songs.length;
  $('my-songs').replaceChildren(...video.songs.map((song) => {
    const title = song.title || 'Canción sin nombre';
    const place = !isFileId(song.id) ? 'YouTube' : song.size ? `En el celular, ${Math.max(0.1, song.size / 1e6).toFixed(1).replace('.', ',')} MB` : 'En el celular';
    const trash = make('button', { type: 'button', className: 'trash', innerHTML: TRASH, onclick: () => removeSong(song.id) });
    trash.setAttribute('aria-label', `Eliminar ${title}`);
    return make('div', {},
      make('a', { href: `#canciones/video/${song.id}` },
        make('span', { textContent: title },
          make('small', { textContent: `${place}. ${song.anchors.length ? 'Ritmo listo' : 'Falta escucharla'}` }))),
      trash);
  }));
}
$('ideas').append(...IDEAS.map((name) => make('a', {
  textContent: name, target: '_blank', rel: 'noopener',
  href: `https://www.youtube.com/results?search_query=${encodeURIComponent(name.replace(',', ''))}`,
})));
function goToSong(id) {
  const hash = `#canciones/video/${id}`;
  if (location.hash === hash) route();
  else location.hash = hash;
}
document.querySelectorAll('.paste').forEach((form) => {
  form.onsubmit = (e) => {
    e.preventDefault();
    const field = form.querySelector('input');
    const id = video.videoId(field.value);
    if (!id) { toast('Ese no parece un enlace de YouTube'); return; }
    field.value = '';
    goToSong(id);
  };
});
document.querySelectorAll('.pick').forEach((input) => {
  input.onchange = async () => {
    const [file] = input.files;
    if (!file) return;
    const id = fileId(file);
    try {
      await putFile(id, file);
      goToSong(id);
    } catch {
      toast('No hay espacio en el celular para guardar esta canción');
    }
    input.value = '';
  };
});
// Las demás canciones guardadas, para cambiar sin salir de la pantalla.
function renderOthers(id) {
  $('v-change').open = false;
  $('v-others').replaceChildren(...video.songs.filter((song) => song.id !== id).map((song) => make('a', { href: `#canciones/video/${song.id}` },
    make('span', { textContent: song.title || 'Canción sin nombre' }))));
}
$('v-remove').onclick = () => {
  const id = location.hash.split('/')[2];
  location.hash = '#canciones';
  // Cambiar de pantalla oculta los avisos; se elimina cuando ya cambió.
  addEventListener('hashchange', () => setTimeout(() => removeSong(id)), { once: true });
};
$('v-share').onclick = () => share('Toca la campana conmigo en esta canción', video.link());

// ---- Transporte ----
$('play').onclick = () => {
  if (running) {
    stop();
    if (view === 'jugar') prepareGame();
  } else if (view === 'jugar') startGame();
  else run(startLab);
};
$('bpm').oninput = (e) => setBpm(+e.target.value);
document.querySelectorAll('[data-bpm]').forEach((b) => { b.onclick = () => setBpm(engine.bpm + +b.dataset.bpm); });
$('auto').checked = prefs.auto;
$('auto').onchange = (e) => { prefs.auto = e.target.checked; save(); };
function setNivel(value) {
  prefs.nivel = value;
  save();
  document.querySelectorAll('[name=nivel]').forEach((i) => { i.checked = i.value === value; });
  drawLab();
}
document.querySelectorAll('[name=nivel]').forEach((i) => { i.onchange = () => setNivel(i.value); });
document.querySelectorAll('[name=clave]').forEach((i) => {
  i.checked = i.value === prefs.clave;
  i.onchange = () => { prefs.clave = i.value; save(); drawLab(); };
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && running) {
    stop();
    if (view === 'jugar') prepareGame();
  }
});

// ---- Navegación: #seccion/detalle ----
let view = 'aprender';
const SECTIONS = ['aprender', 'practicar', 'canciones', 'guia'];

function route() {
  const [first, sub, extra] = location.hash.slice(1).split('/');
  const section = SECTIONS.includes(first) ? first : 'aprender';
  stop();
  video.close();
  live.stop();
  $('toast').hidden = true;
  view = section;
  if (section === 'aprender') {
    const module = /^modulo-([1-6])$/.exec(sub ?? '');
    if (module) { view = 'modulo'; renderModule(module[1] - 1); }
    else if (Object.hasOwn(LESSONS, sub ?? '')) {
      view = 'jugar';
      $('stage-jugar').append($('stage'));
      openGame({ kind: 'lesson', id: sub, lesson: LESSONS[sub], type: LESSONS[sub].type });
    } else renderPath();
  } else if (section === 'canciones') {
    const song = SONGS.find((s) => s.id === sub);
    if (song) {
      view = 'jugar';
      $('stage-jugar').append($('stage'));
      openGame({ kind: 'song', id: song.id, song, type: 'perform' });
    } else if (sub === 'escucha') {
      view = 'vivo';
      live.open();
    } else if (sub === 'video' && extra) {
      const shared = extra.length > 11 && !isFileId(extra) ? video.decodeSong(extra) : null;
      const id = shared?.id ?? (/^[\w-]{11}$/.test(extra) || isFileId(extra) ? extra : null);
      if (id) {
        view = 'video';
        applyVolumes();
        // Un enlace compartido no pisa las marcas propias.
        renderOthers(id);
        video.open(video.find(id) ?? shared ?? { id });
      } else renderSongs();
    } else renderSongs();
  } else if (section === 'practicar') {
    $('stage-lab').append($('stage'));
    $('stage').classList.remove('sin-cuenta');
    setBpm(prefs.bpm);
  }
  document.querySelectorAll('main > .view').forEach((node) => { node.hidden = node.id !== view; });
  document.querySelectorAll('nav a').forEach((a) => {
    if (a.hash === `#${section}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  $('transport').hidden = !(view === 'practicar' || (view === 'jugar' && !isEar()));
  scrollTo(0, 0);
}
addEventListener('hashchange', route);

// ---- Instalar y compartir ----
let installPrompt;
addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  $('install').hidden = false;
});
$('install').onclick = async () => {
  installPrompt.prompt();
  await installPrompt.userChoice;
  $('install').hidden = true; // el navegador solo deja usar el aviso una vez
};
addEventListener('appinstalled', () => { $('install').hidden = true; });

async function share(text, url) {
  try {
    if (navigator.share) await navigator.share({ title: 'Campana', text, url });
    else {
      await navigator.clipboard.writeText(url);
      toast('Enlace copiado');
    }
  } catch { /* la persona cerró el menú */ }
}
$('share').onclick = () => share('Aprende a tocar campana de salsa', new URL('./', location.href).href);

// Canción recibida desde el menú Compartir de Android.
const incoming = new URLSearchParams(location.search);
const sharedId = ['url', 'text', 'title'].map((k) => video.videoId(incoming.get(k))).find(Boolean);
if (location.search) history.replaceState(null, '', `./${sharedId ? `#canciones/video/${sharedId}` : location.hash}`);

buildMixer();
setNivel(prefs.nivel);
mixChanged();
route();
initUpdates($);
