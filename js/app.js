import { Engine } from './engine.js';
import { STEPS, eventsAt, lane } from './patterns.js';
import { createExercises } from './exercises.js';
import { initUpdates } from './updates.js';

const $ = (id) => document.getElementById(id);
const PREFS = 'campana:prefs';
const VIEWS = ['practicar', 'entrar', 'guia'];

const INSTRUMENTS = [
  ['campana', 'Campana', 'La que estás aprendiendo'],
  ['clave', 'Clave', 'La llave de todo el ritmo'],
  ['pulso', 'Pulso', 'Metrónomo, más agudo en el 1'],
  ['congas', 'Congas', 'Base rítmica'],
  ['cascara', 'Cáscara', 'Base rítmica, timbales'],
  ['bajo', 'Bajo', 'Base rítmica'],
];
const ALL = INSTRUMENTS.map(([id]) => id);

const prefs = {
  bpm: 90, clave: '2-3', nivel: 'boca', auto: false, offset: 0,
  mute: { congas: true, cascara: true, bajo: true }, solo: {},
};
try {
  Object.assign(prefs, JSON.parse(localStorage.getItem(PREFS)));
} catch { /* sin preferencias guardadas */ }
const save = () => {
  try { localStorage.setItem(PREFS, JSON.stringify(prefs)); } catch { /* modo privado */ }
};

const engine = new Engine();
engine.offset = prefs.offset;

// ---- Mezcla ----
const audible = (id) => (Object.values(prefs.solo).some(Boolean) ? !!prefs.solo[id] : !prefs.mute[id]);
const labMix = () => Object.fromEntries(ALL.map((id) => [id, audible(id) ? 1 : 0]));

function buildMixer() {
  for (const [id, name, hint] of INSTRUMENTS) {
    const row = document.createElement('div');
    row.innerHTML = `<span>${name}<small>${hint}</small></span>
      <button type="button" class="m" aria-label="Silenciar ${name}">Silenciar</button>
      <button type="button" class="s" aria-label="Solo ${name}">Solo</button>`;
    for (const [cls, key] of [['m', 'mute'], ['s', 'solo']]) {
      const button = row.querySelector(`.${cls}`);
      button.setAttribute('aria-pressed', !!prefs[key][id]);
      button.onclick = () => {
        prefs[key][id] = !prefs[key][id];
        button.setAttribute('aria-pressed', prefs[key][id]);
        save();
        engine.setMix(labMix());
        buildTimeline();
      };
    }
    $('mixer').append(row);
  }
}

// ---- Compás ----
let columns = [];
function buildTimeline() {
  const rows = [['campana', 'Campana'], ['clave', 'Clave']];
  for (const [id, name] of [['congas', 'Congas'], ['cascara', 'Cáscara'], ['bajo', 'Bajo']]) {
    if (audible(id)) rows.push([id, name]);
  }
  columns = Array.from({ length: STEPS }, () => []);
  const bars = [0, 8].map((from) => {
    const bar = document.createElement('div');
    bar.className = 'bar';
    const addRow = (label, cls, fill) => {
      const row = document.createElement('div');
      row.className = `row ${cls}`;
      row.append(Object.assign(document.createElement('b'), { textContent: label }));
      for (let i = from; i < from + 8; i++) {
        const cell = document.createElement('div');
        cell.className = i % 2 ? 'cell y' : 'cell';
        fill(cell, i);
        columns[i].push(cell);
        row.append(cell);
      }
      bar.append(row);
    };
    addRow('', 'nums', (cell, i) => { cell.textContent = i % 2 ? 'y' : i / 2 + 1; });
    for (const [id, name] of rows) {
      const marks = lane(id, prefs);
      addRow(name, audible(id) ? '' : 'off', (cell, i) => {
        if (marks[i]) cell.append(Object.assign(document.createElement('i'), { className: `dot ${marks[i]}` }));
      });
    }
    return bar;
  });
  $('timeline').replaceChildren(...bars);
  $('timeline').setAttribute('aria-label',
    `Compás de 8 tiempos, clave ${prefs.clave}, campana ${prefs.nivel === 'boca' ? 'solo boca en 1, 3, 5 y 7' : 'boca en 1, 3, 5 y 7; cuerpo en 2, 4, 6 y 8 con su y'}`);
}

let lit = -1;
function showStep(step) {
  columns[lit]?.forEach((c) => c.classList.remove('now'));
  columns[step]?.forEach((c) => c.classList.add('now'));
  lit = step;
  showCount(step);
}
function showCount(step) {
  $('count').textContent = Math.floor(Math.max(0, step) / 2) + 1;
  $('count').parentElement.classList.toggle('y', step % 2 === 1);
}

// ---- Campana en pantalla ----
const flashes = {};
function flash(zone) {
  const pad = $(`pad-${zone}`);
  pad.classList.add('on');
  clearTimeout(flashes[zone]);
  flashes[zone] = setTimeout(() => pad.classList.remove('on'), 110);
}
const flashMark = (mark) => mark && flash(mark === 'B' ? 'boca' : 'cuerpo');

async function strike(zone, event) {
  flash(zone);
  await engine.unlock();
  engine.hit(zone);
  exercises.onHit(zone, event);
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

// ---- Transporte ----
let wakeLock;
let session = 0;
function setPlaying(on) {
  $('play').classList.toggle('playing', on);
  $('play').setAttribute('aria-label', on ? 'Parar' : 'Tocar');
  document.querySelectorAll('[name=ejercicio], #ex-demo').forEach((el) => { el.disabled = on; });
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
  exercises.onStop();
  setPlaying(false);
  showStep(-1);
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
      if (audible('campana')) flashMark(lane('campana', prefs)[step]);
    },
  });
}

function setBpm(value) {
  prefs.bpm = engine.bpm = Math.min(220, Math.max(50, Math.round(value)));
  $('bpm').value = $('bpm-out').textContent = prefs.bpm;
  save();
}

async function run(starter) {
  stop();
  setPlaying(true);
  try {
    await starter();
  } catch (error) {
    console.error(error);
    stop();
  }
}

const exercises = createExercises({
  $, engine, prefs, save, run, stop, showCount, flashMark, clearLab: () => showStep(-1),
});

$('play').onclick = () => {
  if ($('play').classList.contains('playing')) stop();
  else run(currentView() === 'entrar' ? exercises.start : startLab);
};
$('bpm').oninput = (e) => setBpm(+e.target.value);
document.querySelectorAll('[data-bpm]').forEach((b) => { b.onclick = () => setBpm(prefs.bpm + +b.dataset.bpm); });
$('auto').checked = prefs.auto;
$('auto').onchange = (e) => { prefs.auto = e.target.checked; save(); };
for (const name of ['clave', 'nivel']) {
  document.querySelectorAll(`[name=${name}]`).forEach((input) => {
    input.checked = input.value === prefs[name];
    input.onchange = () => { prefs[name] = input.value; save(); buildTimeline(); };
  });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && $('play').classList.contains('playing')) stop();
});

// ---- Navegación ----
const currentView = () => (VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : 'practicar');
function showView() {
  const view = currentView();
  stop();
  for (const id of VIEWS) $(id).hidden = id !== view;
  document.querySelectorAll('nav a').forEach((a) => {
    if (a.hash === `#${view}`) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  $('transport').hidden = view === 'guia';
  if (view !== 'guia') $(view === 'entrar' ? 'stage-entrar' : 'stage-lab').append($('stage'));
  exercises.prepare(view === 'entrar');
  scrollTo(0, 0);
}
addEventListener('hashchange', showView);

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

$('share').onclick = async () => {
  const url = new URL('./', location.href).href;
  try {
    if (navigator.share) await navigator.share({ title: 'Campana', text: 'Aprende a tocar campana de salsa', url });
    else {
      await navigator.clipboard.writeText(url);
      $('share').textContent = 'Enlace copiado';
      setTimeout(() => { $('share').textContent = 'Compartir'; }, 2000);
    }
  } catch { /* el usuario cerró el menú */ }
};

buildMixer();
buildTimeline();
setBpm(prefs.bpm);
showView();
initUpdates($);
