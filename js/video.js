// Canción de YouTube con la campana encima. El navegador no deja oír el audio del video,
// así que la persona marca el pulso y la app calcula el resto a partir del reloj del video.
import { eventsAt, lane } from './patterns.js';
import { MIN_TAPS, addAnchor, addMark, beatAt, decodeSong, encodeSong, fitTaps, inChorus, markOne, nextStep, shift, videoId } from './grid.js';
import { createPhrase } from './phrase.js';
import { bellLabel, createTimeline } from './timeline.js';

const STORE = 'campana:canciones';

let api;
function loadApi() {
  api ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(window.YT);
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => { api = null; script.remove(); reject(new Error('sin YouTube')); };
    document.head.append(script);
  });
  return api;
}

// El video informa su posición a saltos; aquí se vuelve un reloj continuo.
function createClock(player) {
  let base = null; // segundo del video cuando performance.now() valía 0, a la velocidad actual
  let rate = 1;
  return {
    get rate() { return rate; },
    reset() { base = null; },
    // Devuelve true si hubo un salto (la persona movió el video).
    sync() {
      const now = performance.now() / 1000;
      const r = player.getPlaybackRate() || 1;
      const raw = player.getCurrentTime() - now * r;
      const jump = base === null || r !== rate || Math.abs(raw - base) > 0.3;
      rate = r;
      base = jump ? raw : base + (raw - base) * 0.04;
      return jump;
    },
    at: (perfMs) => base + (perfMs / 1000) * rate,
  };
}

export function createVideo({ $, engine, prefs, toast }) {
  const timeline = createTimeline($('v-timeline'));
  const phrase = createPhrase($('v-phrase'));
  let songs = {};
  try { songs = JSON.parse(localStorage.getItem(STORE)) ?? {}; } catch { /* sin canciones */ }
  let song = null, player = null, clock = null, timer, frame, taps = [], marking = true, cursor = 0, token = null;

  const store = () => {
    if (song?.anchors.length) songs[song.id] = song;
    try { localStorage.setItem(STORE, JSON.stringify(songs)); } catch { /* modo privado */ }
  };
  // Solo descansa en el verso si la persona lo pidió y ya marcó algún coro.
  const byChorus = () => prefs.parte === 'coro' && song.marks.length > 0;
  const playing = () => player?.getPlayerState?.() === 1;

  function render() {
    const ready = song.anchors.length > 0;
    $('v-tap').hidden = !marking;
    $('v-tools').hidden = marking || !ready;
    $('v-help').textContent = marking
      ? 'Dale ▶ al video. Cuando sientas el ritmo, toca este botón con cada paso del pie, sin parar.'
      : 'Mira si el 1 cae donde vuelve a empezar la frase. Si no, corrígelo con estos botones.';
    $('v-count').textContent = `Faltan ${Math.max(0, MIN_TAPS + 4 - taps.length)} toques`;
    const bell = lane('campana', { nivel: prefs.nivel, clave: song.clave || '2-3' });
    const rows = [{ name: 'Campana', marks: bell }];
    if (song.clave) rows.push({ name: 'Clave', marks: lane('clave', { clave: song.clave }) });
    timeline.draw(rows, bellLabel(bell));
    phrase.draw(!marking && prefs.nivel !== 'boca' ? bell : null);
    // Los 8 tiempos solo hacen falta para comparar con la clave o tocar solo boca.
    $('v-timeline').hidden = marking || (prefs.nivel !== 'boca' && !song.clave);
    document.querySelectorAll('[name=v-clave]').forEach((i) => { i.checked = i.value === song.clave; });
    document.querySelectorAll('[name=v-parte]').forEach((i) => { i.checked = i.value === prefs.parte; });
    $('v-coros').hidden = prefs.parte !== 'coro';
    $('v-bell').checked = prefs.videoBell !== false;
    if (ready) $('v-bpm').textContent = `${Math.round(60 / song.anchors[0].T)} BPM`;
    const coros = song.marks.filter((m) => m.coro).length;
    $('v-marks').textContent = song.marks.length
      ? `${coros} ${coros === 1 ? 'coro marcado' : 'coros marcados'}.`
      : 'Marca dónde empieza cada coro y la app te avisará cuándo tocar.';
  }

  const update = (changes) => {
    Object.assign(song, changes);
    engine.silence();
    cursor = 0;
    store();
    render();
  };

  function schedule() {
    if (!playing()) { clock.reset(); return; }
    if (clock.sync()) { engine.silence(); cursor = 0; phrase.reset(); }
    if (marking || !song.anchors.length) return;
    const lag = engine.latency + engine.offset;
    const v = clock.at(performance.now());
    const horizon = v + (0.18 + Math.max(0, lag)) * clock.rate;
    cursor = Math.max(cursor, v);
    for (let guard = 0; guard < 32; guard++) {
      const { time, step } = nextStep(song.anchors, cursor);
      if (time > horizon) break;
      cursor = time;
      const channels = [];
      const rest = byChorus() && !inChorus(song.marks, time + 0.05);
      if (prefs.videoBell !== false && !rest) channels.push('campana');
      if (song.clave) channels.push('clave');
      const when = engine.now + (time - v) / clock.rate - lag;
      if (when < engine.now) continue;
      for (const e of eventsAt(0, step, channels, { nivel: prefs.nivel, clave: song.clave || '2-3' })) engine.playAt(e, when);
    }
  }

  function draw() {
    frame = requestAnimationFrame(draw);
    if (marking || !song?.anchors.length || !playing()) return;
    const v = clock.at(performance.now());
    if (!Number.isFinite(v)) return;
    const has = byChorus();
    const on = !has || inChorus(song.marks, v + 0.05);
    const step = Math.floor(beatAt(song.anchors, v) * 2);
    timeline.show(step);
    if (on) phrase.show(step);
    else phrase.reset();
    const soon = !on && inChorus(song.marks, v + 8 * song.anchors[0].T);
    const text = !has ? (prefs.parte === 'coro' ? 'Marca dónde empieza el coro' : '¡Toca toda la canción!') : on ? 'Coro: ¡toca!' : soon ? 'Prepárate: ya viene el coro' : 'Verso: todavía no toques';
    if ($('v-status').textContent !== text) $('v-status').textContent = text;
    $('v-status').classList.toggle('cue', has && (on || soon));
  }

  async function open(next) {
    close();
    const mine = (token = {});
    song = { marks: [], anchors: [], clave: '', title: '', ...next };
    marking = !song.anchors.length;
    taps = [];
    $('v-status').textContent = 'Cargando el video…';
    $('v-status').classList.remove('cue');
    $('v-open').href = `https://www.youtube.com/watch?v=${song.id}`;
    render();
    try {
      const YT = await loadApi();
      if (token !== mine) return;
      const slot = document.createElement('div');
      $('v-frame').replaceChildren(slot);
      player = new YT.Player(slot, {
        videoId: song.id, width: '100%', height: '100%',
        playerVars: { playsinline: 1, rel: 0, origin: location.origin },
        events: {
          onReady() {
            if (token !== mine) return;
            clock = createClock(player);
            song.title = player.getVideoData?.()?.title || song.title;
            store();
            $('v-status').textContent = marking ? 'Marca el pulso' : 'Dale ▶ al video';
            timer = setInterval(schedule, 30);
            draw();
          },
          onError(e) {
            if (token !== mine) return;
            $('v-status').textContent = e.data === 101 || e.data === 150
              ? 'Quien subió este video no deja usarlo en otras apps. Prueba con otra versión de la canción.'
              : 'No pude abrir este video. Revisa el enlace o prueba con otro.';
          },
        },
      });
    } catch {
      if (token === mine) $('v-status').textContent = 'No pude conectarme a YouTube. Revisa tu internet.';
    }
  }

  function close() {
    token = null;
    clearInterval(timer);
    cancelAnimationFrame(frame);
    engine.silence();
    try { player?.destroy?.(); } catch { /* el video no alcanzó a cargar */ }
    player = clock = null;
    $('v-frame').replaceChildren();
  }

  $('v-tap').addEventListener('pointerdown', async (e) => {
    if (!clock || !playing()) { toast('Primero dale ▶ al video'); return; }
    const t = clock.at(e.timeStamp);
    if (!Number.isFinite(t)) return;
    engine.unlock();
    // Una pausa larga entre toques significa que se empezó de nuevo.
    if (taps.length && (t - taps.at(-1) > 2.5 || t < taps.at(-1))) taps = [];
    taps.push(t);
    $('v-tap').classList.add('on');
    setTimeout(() => $('v-tap').classList.remove('on'), 90);
    if (taps.length < MIN_TAPS + 4) { $('v-count').textContent = `Faltan ${MIN_TAPS + 4 - taps.length} toques`; return; }
    const fit = fitTaps(taps);
    taps = [];
    if (!fit) {
      toast('Salió disparejo. Inténtalo otra vez, con calma.');
      render();
      return;
    }
    marking = false;
    update({ anchors: addAnchor(song.anchors, fit) });
  });
  $('v-tap').addEventListener('click', () => engine.unlock()); // Android solo libera el sonido al soltar

  const here = (e) => {
    if (clock && playing()) return clock.at(e.timeStamp);
    toast('Hazlo mientras suena el video');
    return NaN;
  };
  $('v-one').addEventListener('pointerdown', (e) => {
    const t = here(e);
    if (!Number.isNaN(t)) update({ anchors: markOne(song.anchors, t) });
  });
  document.querySelectorAll('[data-shift]').forEach((b) => {
    b.onclick = () => update({ anchors: shift(song.anchors, player?.getCurrentTime?.() ?? 0, +b.dataset.shift) });
  });
  $('v-again').onclick = () => { marking = true; taps = []; engine.silence(); $('v-status').textContent = 'Marca el pulso otra vez'; $('v-status').classList.remove('cue'); render(); };
  document.querySelectorAll('[name=v-clave]').forEach((i) => { i.onchange = () => { engine.unlock(); update({ clave: i.value }); }; });
  document.querySelectorAll('[name=v-rate]').forEach((i) => { i.onchange = () => player?.setPlaybackRate?.(+i.value); });
  document.querySelectorAll('[name=v-parte]').forEach((i) => { i.onchange = () => { prefs.parte = i.value; engine.unlock(); update({}); }; });
  $('v-bell').onchange = (e) => { prefs.videoBell = e.target.checked; engine.unlock(); update({}); };
  for (const [id, coro] of [['v-coro', true], ['v-verso', false]]) {
    $(id).addEventListener('pointerdown', (e) => {
      const t = here(e);
      if (Number.isNaN(t)) return;
      // Se acomoda al 1 más cercano.
      const b = beatAt(song.anchors, t);
      const T = song.anchors[0].T;
      update({ marks: addMark(song.marks, Math.max(0, t - (b > 4 ? b - 8 : b) * T), coro) });
      toast(coro ? 'Coro marcado' : 'Verso marcado');
    });
  }
  $('v-clear').onclick = () => update({ marks: [] });

  return {
    open, close, videoId, decodeSong,
    get songs() { return Object.values(songs); },
    find: (id) => songs[id],
    remove(id) { delete songs[id]; song = null; store(); },
    link: () => `${new URL('./', location.href).href}#canciones/video/${encodeSong(song)}`,
    get ready() { return !!song?.anchors.length; },
    refresh: () => song && render(),
  };
}
