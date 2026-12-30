// Canción de la persona (archivo o YouTube) con la campana encima.
// Un archivo se analiza directo. El navegador no entrega el audio de un video de YouTube, así que
// la app lo oye una vez por el micrófono y guarda el ritmo; marcar el paso a mano queda de respaldo.
import { voiceAt } from './engine.js';
import { createTabs } from './tabs.js';
import { createAdorno } from './adorno.js';
import { adornoAt, eventsAt, lane, nextAdorno } from './patterns.js';
import { MIN_TAPS, addAnchor, addMark, beatAt, decodeSong, encodeSong, extend, fitTaps, inChorus, lapAt, markOne, nextStep, shift, speedUp, thin, videoId } from './grid.js';
import { analyzeFile, openLive } from './ear.js';
import { cleanFiles, deleteFile, getFile, isFileId } from './files.js';
import { GENRES, rotate } from './listen.js';
import { createPhrase } from './phrase.js';
import { bellLabel, createTimeline } from './timeline.js';

const STORE = 'campana:canciones';
const LISTEN = 25; // segundos mínimos para reconocer el ritmo por el micrófono

const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];

// El reproductor de un archivo, con la misma forma que el de YouTube.
const filePlayer = (audio, url) => ({
  getPlayerState: () => (audio.paused || audio.ended ? 2 : 1),
  getPlaybackRate: () => audio.playbackRate,
  getCurrentTime: () => audio.currentTime,
  setPlaybackRate(rate) { audio.playbackRate = rate; },
  setVolume(percent) { audio.volume = percent / 100; },
  playVideo: () => audio.play(),
  destroy() { audio.pause(); audio.removeAttribute('src'); URL.revokeObjectURL(url); },
});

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

export function createVideo({ $, applyVolumes, engine, prefs, toast, setNivel }) {
  const timeline = createTimeline($('v-timeline'));
  const phrase = createPhrase($('v-phrase'));
  const sign = createAdorno($('v-adorno'));
  const tabs = createTabs($('v-tabs'));
  let songs = {};
  try {
    songs = JSON.parse(localStorage.getItem(STORE)) ?? {};
    cleanFiles(Object.keys(songs)).catch(() => {});
  } catch { /* sin canciones */ }
  let song = null, player = null, clock = null, timer, frame, taps = [], mode = 'listen', mic = null, hearing = null, cursor = 0, token = null;

  // Mientras la app oye por el micrófono, el video suena completo para reconocerlo bien.
  let volume = 1;
  const setVolume = (value = volume) => {
    volume = value;
    player?.setVolume?.(Math.round(mic ? 100 : volume * 100));
  };

  const store = () => {
    // Lo que ya tiene ritmo se guarda solo, para no perder lo escuchado.
    if (song && (song.anchors.length || songs[song.id])) songs[song.id] = song;
    try { localStorage.setItem(STORE, JSON.stringify(songs)); } catch { /* modo privado */ }
  };
  // En bachata y merengue la campana marca el paso, salvo que se escoja un patrón de salsa.
  const dance = () => !!song.genre && song.genre !== 'salsa';
  const stepping = () => dance() && prefs.paso !== false;
  const level = () => (stepping() ? song.genre : prefs.nivel);
  const bellNow = () => ({ nivel: level(), clave: song.clave || '2-3' });
  // Los adornos son de salsa: no se mezclan con la marcación de bachata y merengue.
  const adorning = () => !!prefs.adornos && !stepping() && mode === 'ready' && song.anchors.length > 0;
  function showAdorno(lap, step, on) {
    const next = adorning() ? nextAdorno(lap, bellNow()) : null;
    if (next && !on) next.phase = 'luego';
    sign.show(next, step);
    const now = next?.phase === 'ahora';
    $('v-phrase').classList.toggle('descansa', now);
    $('v-timeline').classList.toggle('descansa', now);
  }
  // Solo descansa en el verso si la persona lo pidió y ya marcó algún coro.
  const byChorus = () => prefs.parte === 'coro' && song.marks.length > 0;
  const playing = () => player?.getPlayerState?.() === 1;

  // Lo que se marca a mano trae el retraso del dedo; lo que la app escucha, no.
  const lag = () => engine.latency + (song.heard ? 0 : engine.offset) + (prefs.nudge ?? 0);
  const status = (text, cue = false) => {
    if ($('v-status').textContent !== text) $('v-status').textContent = text;
    $('v-status').classList.toggle('cue', cue);
  };

  const doubtful = () => {
    const enough = GENRES[song.genre].sure;
    return song.sure.uno < enough.uno || song.sure.lado < enough.lado;
  };
  // Si la app duda, deja a la vista cómo corregirla.
  const firstTab = () => tabs.show(song.auto && doubtful() ? 'v-p-ritmo' : 'v-p-sonido');

  // mode: 'listen' (falta escucharla), 'hand' (marcar el paso) o 'ready'
  function render() {
    const file = isFileId(song.id);
    const marking = mode !== 'ready';
    const saved = !!songs[song.id];
    $('v-save').textContent = saved ? 'Guardada en Mis canciones ✓' : 'Guardar en Mis canciones';
    $('v-save').disabled = saved;
    $('v-remove').hidden = !saved;
    $('v-listen').hidden = mode !== 'listen';
    $('v-hand').hidden = mode !== 'hand';
    $('v-tools').hidden = $('v-vol').hidden = $('v-more').hidden = marking;
    tabs.show();
    // Antes de tener el ritmo solo sirven la velocidad de la canción y lo de guardar o eliminar.
    if (marking) {
      $('v-p-campana').hidden = $('v-p-ritmo').hidden = true;
      $('v-p-sonido').hidden = $('v-p-mas').hidden = false;
    }
    $('v-vol-note').hidden = !mic;
    $('v-listen-text').textContent = file
      ? 'La app va a escuchar el archivo para encontrar el ritmo y el 1.'
      : 'Solo esta vez, quita los audífonos, sube el volumen y deja sonar la canción completa. A los 25 segundos la app empieza a tocar, y sigue oyendo para corregirse. Después ya se acuerda.';
    $('v-hear').hidden = !!mic;
    $('v-hearing').hidden = !mic || marking;
    $('v-by-hand').hidden = !!mic;
    $('v-count').textContent = `Faltan ${Math.max(0, MIN_TAPS + 4 - taps.length)} toques`;
    $('v-auto').hidden = !song.auto;
    $('v-share').hidden = $('v-web').hidden = file;
    if (song.auto) {
      const { half } = GENRES[song.genre];
      $('v-sure').textContent = doubtful()
        ? 'Encontré el ritmo, pero no estoy segura de dónde va el 1. Oye si la campana encaja; si se siente corrida, prueba otra.'
        : `Encontré el ritmo y el 1. Si aun así la campana se siente corrida, prueba otra.${half ? ' En este ritmo el 1 y el 5 suenan casi igual: si la voz los dice al revés, prueba otra una vez.' : ''}`;
      if (song.until && !mic) {
        const s = Math.round(song.until);
        $('v-sure').textContent += ` La escuché hasta el minuto ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}; de ahí en adelante se puede correr. Para que quede bien, toca «Más» y «Escuchar la canción otra vez», y déjala sonar completa.`;
      }
    }
    $('v-genero').hidden = !song.auto;
    document.querySelectorAll('[name=v-genero]').forEach((i) => { i.checked = i.value === (song.genre ?? 'salsa'); i.disabled = !!song.all && !song.all[i.value]; });
    $('v-paso').hidden = !dance();
    const bell = lane('campana', { nivel: level(), clave: song.clave || '2-3' });
    const rows = [{ name: 'Campana', marks: bell }];
    if (song.clave) rows.push({ name: 'Clave', marks: lane('clave', { clave: song.clave }) });
    timeline.draw(rows, bellLabel(bell));
    document.querySelectorAll('[name=v-nivel]').forEach((i) => { i.checked = i.value === (stepping() ? 'paso' : prefs.nivel); });
    const words = !stepping() && prefs.nivel !== 'boca';
    phrase.draw(!marking && words ? bell : null);
    // Los 8 tiempos solo hacen falta para comparar con la clave o tocar solo boca.
    $('v-timeline').hidden = marking || (words && !song.clave);
    $('v-adornos').checked = !!prefs.adornos;
    $('v-adornos').parentElement.hidden = stepping();
    showAdorno(0, -1, false);
    document.querySelectorAll('[name=v-clave]').forEach((i) => { i.checked = i.value === song.clave; });
    document.querySelectorAll('[name=v-parte]').forEach((i) => { i.checked = i.value === prefs.parte; });
    $('v-coros').hidden = prefs.parte !== 'coro';
    $('v-voice').checked = !!prefs.voz;
    $('v-bell').checked = prefs.videoBell !== false;
    if (!marking) $('v-speed').textContent = `${Math.round(60 / song.anchors[0].T)} BPM`;
    $('v-speed-back').hidden = !song.speed;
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
    if (mode !== 'ready' || !song.anchors.length) return;
    if (!engine.ctx) engine.unlock().catch(() => {});
    if (engine.ctx?.state !== 'running') return;
    const late = lag();
    const v = clock.at(performance.now());
    // Con la pantalla bloqueada el celular despierta la app menos seguido.
    const horizon = v + ((document.hidden ? 2.5 : 0.22) + Math.max(0, late)) * clock.rate;
    cursor = Math.max(cursor, v);
    for (let guard = 0; guard < 64; guard++) {
      const { time, step } = nextStep(song.anchors, cursor);
      if (time > horizon) break;
      cursor = time;
      const channels = [];
      const rest = byChorus() && !inChorus(song.marks, time + 0.05);
      if (prefs.videoBell !== false && !rest) channels.push('campana');
      if (song.clave) channels.push('clave');
      const when = engine.now + (time - v) / clock.rate - late;
      if (when < engine.now) continue;
      const marks = adorning() ? adornoAt(lapAt(song.anchors, time), bellNow())?.marks : null;
      for (const e of [...eventsAt(0, step, channels, { ...bellNow(), marks }), ...(prefs.voz ? voiceAt(step) : [])]) engine.playAt(e, when);
    }
  }

  function draw() {
    frame = requestAnimationFrame(draw);
    if (mode !== 'ready' || !song?.anchors.length || !playing()) return;
    const v = clock.at(performance.now());
    if (!Number.isFinite(v)) return;
    const has = byChorus();
    const on = !has || inChorus(song.marks, v + 0.05);
    const step = Math.floor(beatAt(song.anchors, v) * 2);
    timeline.show(step);
    if (prefs.adornos) showAdorno(lapAt(song.anchors, v), step, on);
    if (on) phrase.show(step);
    else phrase.reset();
    const soon = !on && inChorus(song.marks, v + 8 * song.anchors[0].T);
    const text = !has ? (prefs.parte === 'coro' ? 'Marca dónde empieza el coro' : '¡Toca toda la canción!') : on ? 'Coro: ¡toca!' : soon ? 'Prepárate: ya viene el coro' : 'Verso: todavía no toques';
    status(engine.ctx?.state === 'running' ? text : 'Toca la pantalla una vez para que suene la campana', has && (on || soon));
  }

  function ready() {
    clock = createClock(player);
    setVolume();
    timer = setInterval(schedule, 30);
    draw();
    render();
  }

  async function openFile(mine) {
    const file = await getFile(song.id);
    if (token !== mine) return;
    if (!file) { status('Esta canción ya no está en la app. Vuelve a escogerla.'); return; }
    song.title ||= file.name.replace(/\.\w+$/, '');
    song.size = file.size;
    songs[song.id] = song;
    store();
    const audio = Object.assign(new Audio(), { controls: true, preservesPitch: true });
    const url = URL.createObjectURL(file);
    audio.src = url;
    $('v-frame').replaceChildren(audio);
    player = filePlayer(audio, url);
    ready();
    if (mode === 'ready') status('Dale ▶ a la canción');
    else await hearFile(file);
  }

  async function openYouTube(mine) {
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
          song.title = player.getVideoData?.()?.title || song.title;
          store();
          ready();
          status(mode === 'ready' ? 'Dale ▶ al video' : 'Falta que la app la escuche');
        },
        onError(e) {
          if (token !== mine) return;
          status(e.data === 101 || e.data === 150
            ? 'Quien subió este video no deja usarlo en otras apps. Prueba con otra versión de la canción.'
            : 'No pude abrir este video. Revisa el enlace o prueba con otro.');
        },
      },
    });
  }

  async function open(next) {
    close();
    const mine = (token = {});
    song = { marks: [], anchors: [], clave: '', title: '', genre: 'salsa', ...next };
    mode = song.anchors.length ? 'ready' : 'listen';
    taps = [];
    firstTab();
    const file = isFileId(song.id);
    $('v-frame').classList.toggle('audio', file);
    status(file ? 'Abriendo la canción…' : 'Cargando el video…');
    $('v-open').href = `https://www.youtube.com/watch?v=${song.id}`;
    render();
    try {
      await (file ? openFile(mine) : openYouTube(mine));
    } catch (error) {
      console.error(error);
      if (token === mine) status(file ? 'No pude abrir este archivo. Prueba con otro.' : 'No pude conectarme a YouTube. Revisa tu internet.');
    }
  }

  function close() {
    token = null;
    stopMic();
    clearInterval(timer);
    clearTimeout(reviewing);
    cancelAnimationFrame(frame);
    engine.silence();
    try { player?.destroy?.(); } catch { /* el video no alcanzó a cargar */ }
    player = clock = null;
    $('v-frame').replaceChildren();
  }

  // Lo que marca la persona es una ayuda. Si la app oyó la canción y está muy segura de otro 1,
  // a los pocos segundos lo corrige; si la persona insiste, se queda con el de ella.
  let reviewing;
  function review() {
    clearTimeout(reviewing);
    if (!song.auto || song.insist || song.sure.uno < GENRES[song.genre].sure.uno * 1.4 || song.sure.lado < GENRES[song.genre].sure.lado) return;
    const mine = token;
    reviewing = setTimeout(() => {
      if (token !== mine || mode !== 'ready') return;
      const t = clock?.at(performance.now()) ?? 0;
      // En bachata y merengue no se discute el cambio del 1 por el 5.
      const turn = GENRES[song.genre].half ? 4 : 8;
      const gap = Math.abs(((beatAt(song.anchors, t) - beatAt(song.auto.anchors, t) + 8 + turn / 2) % turn) - turn / 2);
      if (gap < 0.3) return;
      Object.assign(song, { heard: true, insist: true });
      song.auto.choice = 0;
      update({ anchors: song.auto.anchors, speed: 0 });
      toast('Me fijé otra vez: el 1 va aquí. Si no, márcalo de nuevo');
    }, 10000);
  }

  // ---- Escuchar ----
  // found: { genre, all }. Guarda los tres ritmos para poder cambiar sin volver a oír.
  function remember({ genre, all }, byMic) {
    song.all = Object.fromEntries(Object.entries(all).map(([name, one]) => [name, one && {
      anchors: thin(one.anchors), options: one.options.slice(0, 8), sure: one.sure,
    }]));
    use(song.picked && song.all[song.genre] ? song.genre : genre);
    const end = song.auto.anchors.at(-1).t, total = player.getDuration?.() ?? 0;
    song.until = byMic && !(total && end > total - 25) ? end : null;
  }
  function use(genre) {
    const { anchors, options, sure } = song.all[genre];
    Object.assign(song, { genre, sure, heard: true, speed: song.insist ? song.speed : 0, auto: { anchors, options, choice: 0 } });
  }
  function learn(found, byMic) {
    song.insist = false;
    song.clave = '';
    remember(found, byMic);
    mode = 'ready';
    firstTab();
    update({ anchors: song.auto.anchors });
  }

  async function hearFile(file) {
    const mine = token;
    mode = 'listen';
    render();
    $('v-hear').disabled = true;
    status('Escuchando la canción…', true);
    try {
      file ??= await getFile(song.id);
      const found = await analyzeFile(file);
      if (token !== mine) return;
      if (found) {
        learn(found);
        status('¡Lista! Dale ▶ a la canción');
      } else status('No le encontré un ritmo parejo a esta canción. Prueba con otra o marca el paso tú.');
    } catch (error) {
      console.error(error);
      if (token === mine) status('No pude leer este archivo. Prueba con un MP3.');
    } finally {
      $('v-hear').disabled = false;
    }
  }

  function stopMic() {
    clearInterval(hearing);
    mic?.stop();
    mic = null;
    setVolume();
  }

  // Deja de oír y conserva lo aprendido.
  function finish(text) {
    stopMic();
    render();
    if (mode === 'ready') toast('Guardada en Mis canciones');
    status(text ?? 'Falta que la app la escuche');
  }

  // Lo nuevo reemplaza lo anterior, salvo que la persona haya insistido con su 1.
  function improve(found) {
    if (!song.auto || mode !== 'ready') { learn(found, true); return; }
    const { genre, heard } = song;
    remember(found, true);
    song.heard = heard;
    if (!song.insist && heard) song.anchors = song.auto.anchors;
    store();
    if (song.genre !== genre) render();
  }

  async function hearVideo() {
    const mine = token;
    if (!clock) { toast('Espera a que cargue el video'); return; }
    await engine.unlock();
    engine.silence();
    applyVolumes();
    mode = 'listen';
    // samples: diferencia entre el reloj del video y el del audio. Si salta (anuncio, internet lento,
    // la persona movió el video) lo que sigue ya no pega con lo anterior.
    let samples = [], since = null, next = LISTEN, quiet = 0, ended = false, delay = null;
    try {
      mic = await openLive(engine.ctx, engine.output, {
        playing: () => song.genre,
        whole: () => since !== null && (ended || engine.now - since >= next),
        onEnd: () => finish('El celular apagó el micrófono.'),
        onHeard(heard, end) {
          if (token !== mine || !mic) return;
          if (heard.delay !== null) delay = heard.delay;
          // El micrófono oye un sonido programado después de «delay»; parte de eso es la salida.
          const input = delay === null ? 0.04 : Math.max(0, delay - engine.latency);
          quiet = heard.level < 0.003 || heard.alone ? quiet + 1 : 0;
          if (heard.found && samples.length) {
            const mid = median(samples);
            const total = player.getDuration?.() ?? 0;
            // Lo que se oyó antes de que arrancara el video no cuenta.
            const from = since + mid;
            for (const [name, one] of Object.entries(heard.found.all)) {
            if (!one) continue;
            one.anchors = one.anchors.map((a) => ({ ...a, t: a.t + end - input + mid })).filter((a) => a.t > from - 1 && (!total || a.t < total));
            if (one.anchors.length < 3) heard.found.all[name] = null;
          }
          // Al principio espera a estar segura; si no lo logra, propone lo mejor que tiene y avisa.
          const best = heard.found.all[heard.found.genre];
          if (best && (mode === 'ready' || ended || end - since > 55 || best.sure.uno >= GENRES[heard.found.genre].sure.uno)) improve(heard.found);
        }
          if (heard.tail && samples.length && mode === 'ready' && song.heard && !song.speed) {
          const t = heard.tail.t + end - input + median(samples);
          if (t > song.anchors.at(-1).t) song.anchors = extend(song.anchors, { ...heard.tail, t });
        }
        if (since !== null && engine.now - since >= next) next = (engine.now - since) * 1.15 + 6;
          if (ended) finish('¡Lista! La aprendí completa');
          else if (mode === 'ready' && quiet >= 3) finish('¡Lista! Ya puedes usar audífonos');
        },
      });
    } catch (error) {
      console.error(error);
      status(error.name === 'NotAllowedError' ? 'La app necesita permiso para usar el micrófono.' : 'No pude usar el micrófono.');
      return;
    }
    if (token !== mine) { stopMic(); return; }
    setVolume();
    render();
    player.setPlaybackRate(1);
    document.querySelector('[name=v-rate][value="1"]').checked = true;
    player.playVideo?.();
    hearing = setInterval(() => {
      if (ended) return;
      const state = player.getPlayerState();
      if (mode === 'ready') {
        if (state === 0) { ended = true; return; } // el próximo pedazo trae el análisis final
        if (state === 2) { finish('Dale ▶ al video'); return; }
      }
      if (state !== 1) {
        if (mode !== 'ready') { since = null; samples = []; status('Dale ▶ al video para que lo escuche', true); }
        return;
      }
      const offset = clock.at(performance.now()) - engine.now;
      if (!Number.isFinite(offset)) return;
      if (samples.length && Math.abs(offset - median(samples)) > 0.25) {
        if (mode === 'ready') { finish('El video se movió. Sigo con lo que ya aprendí.'); return; }
        since = null;
      }
      if (since === null) {
        samples = [];
        mic.restart();
        since = engine.now;
        next = LISTEN;
        return;
      }
      samples.push(offset);
      if (mode === 'ready') return;
      const left = Math.ceil(LISTEN - (engine.now - since));
      if (quiet >= 2) status('Casi no oigo la canción. Quita los audífonos y sube el volumen.', true);
      else if (left < -5) status('Todavía no le encuentro el ritmo. Sigo escuchando…', true);
      else status(`Escuchando… ${left <= 1 ? 'falta 1 segundo' : `faltan ${left} segundos`}`, true);
    }, 500);
  }

  // Al volver a una canción guardada, el primer toque despierta el sonido.
  document.addEventListener('pointerdown', () => { if (song && player) engine.unlock().catch(() => {}); });

  $('v-hear').onclick = () => {
    if (isFileId(song.id)) hearFile(); else hearVideo();
  };
  $('v-save').onclick = () => {
    songs[song.id] = song;
    store();
    render();
    toast('Guardada en Mis canciones');
  };
  $('v-stop').onclick = () => finish('¡Lista! Ya puedes usar audífonos');
  $('v-relisten').onclick = () => (stopMic(), isFileId(song.id) ? hearFile() : hearVideo());
  $('v-by-hand').onclick = $('v-again').onclick = () => {
    stopMic();
    mode = 'hand';
    taps = [];
    engine.silence();
    status('Marca el paso');
    render();
  };
  $('v-other').onclick = () => {
    const { options, anchors } = song.auto;
    song.auto.choice = (song.auto.choice + 1) % options.length;
    engine.unlock();
    update({ anchors: rotate(anchors, options[song.auto.choice]), speed: 0 });
    toast(song.auto.choice ? `Opción ${song.auto.choice + 1} de ${options.length}` : 'De vuelta a la primera');
  };
  document.querySelectorAll('[data-nudge]').forEach((b) => {
    b.onclick = () => {
      prefs.nudge = Math.round(((prefs.nudge ?? 0) + +b.dataset.nudge) * 1000) / 1000;
      engine.unlock();
      update({});
      toast(prefs.nudge ? `${Math.abs(prefs.nudge * 1000)} milésimas ${prefs.nudge > 0 ? 'antes' : 'después'}` : 'Sin ajuste');
    };
  });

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
    mode = 'ready';
    // Con ritmo automático la persona prefirió empezar de cero.
    const base = song.heard ? [] : song.anchors;
    song.heard = false;
    update({ anchors: addAnchor(base, fit), speed: 0 });
    review();
  });
  $('v-tap').addEventListener('click', () => engine.unlock()); // Android solo libera el sonido al soltar

  const now = () => player?.getCurrentTime?.() ?? 0;
  // Un ajuste con botones es a propósito: la app no lo deshace.
  const keep = (changes) => {
    clearTimeout(reviewing);
    engine.unlock();
    update({ insist: true, ...changes });
  };

  const here = (e) => {
    if (clock && playing()) return clock.at(e.timeStamp);
    toast('Hazlo mientras suena el video');
    return NaN;
  };
  $('v-one').addEventListener('pointerdown', (e) => {
    const t = here(e);
    if (!Number.isNaN(t)) { update({ anchors: markOne(song.anchors, t, song.heard) }); review(); }
  });
  document.querySelectorAll('[data-shift]').forEach((b) => {
    b.onclick = () => {
      // Si la app encontró el ritmo, se corre toda la canción; si se marcó a mano, desde aquí.
      const from = song.heard ? -Infinity : now();
      keep({ anchors: shift(song.anchors, from, +b.dataset.shift) });
      toast(+b.dataset.shift > 0 ? 'La campana se corrió un tiempo: +1' : 'La campana se corrió un tiempo: −1');
    };
  });
  document.querySelectorAll('[data-speed]').forEach((b) => {
    b.onclick = () => {
      const bpm = +b.dataset.speed;
      keep({ anchors: speedUp(song.anchors, now(), bpm), speed: (song.speed ?? 0) + bpm });
      toast(`Campana ${bpm > 0 ? 'más rápida' : 'más lenta'}: ${$('v-speed').textContent}`);
    };
  });
  $('v-speed-back').onclick = () => {
    keep({ anchors: speedUp(song.anchors, now(), -song.speed), speed: 0 });
    toast('Volví a la velocidad de antes');
  };
  document.querySelectorAll('[name=v-clave]').forEach((i) => { i.onchange = () => { engine.unlock(); update({ clave: i.value }); }; });
  document.querySelectorAll('[name=v-nivel]').forEach((i) => { i.onchange = () => {
    if (dance()) prefs.paso = i.value === 'paso';
    if (i.value !== 'paso') setNivel(i.value);
    engine.unlock();
    update({});
  }; });
  document.querySelectorAll('[name=v-genero]').forEach((i) => { i.onchange = () => {
    song.picked = true;
    if (!song.all) {
      // Se guardó con una versión anterior, que solo conocía la salsa.
      if (isFileId(song.id)) { song.genre = i.value; hearFile(); return; }
      toast('Para cambiar el ritmo, toca «Más» y «Escuchar la canción otra vez»');
      render();
      return;
    }
    song.insist = false;
    use(i.value);
    engine.unlock();
    update({ anchors: song.auto.anchors });
  }; });
  document.querySelectorAll('[name=v-rate]').forEach((i) => { i.onchange = () => player?.setPlaybackRate?.(+i.value); });
  document.querySelectorAll('[name=v-parte]').forEach((i) => { i.onchange = () => { prefs.parte = i.value; engine.unlock(); update({}); }; });
  $('v-voice').onchange = (e) => { prefs.voz = e.target.checked; engine.unlock(); update({}); };
  $('v-adornos').onchange = (e) => { prefs.adornos = e.target.checked; engine.unlock(); update({}); };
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
    open, close, setVolume, videoId, decodeSong,
    get songs() { return Object.values(songs).reverse(); },
    find: (id) => songs[id],
    // Devuelve cómo deshacerlo.
    remove(id) {
      const gone = songs[id];
      if (!gone) return null;
      delete songs[id];
      if (song?.id === id) song = null;
      store();
      return () => { songs[id] = gone; store(); };
    },
    cleanFile(id) { if (isFileId(id) && !songs[id]) deleteFile(id).catch(() => {}); },
    link: () => `${new URL('./', location.href).href}#canciones/video/${encodeSong(song)}`,
    get ready() { return !!song?.anchors.length; },
    refresh: () => song && render(),
  };
}
