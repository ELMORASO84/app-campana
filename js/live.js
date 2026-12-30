// Modo escucha: suena música afuera, la app la oye, encuentra el 1 y toca la campana y la voz encima.
import { eventsAt, lane } from './patterns.js';
import { voiceAt } from './engine.js';
import { openLive } from './ear.js';
import { createFollower } from './follow.js';
import { createTabs } from './tabs.js';
import { createPhrase } from './phrase.js';
import { bellLabel, createTimeline } from './timeline.js';

const FAR = 20; // segundos que se recuerda el último retraso medido

export function createLive({ $, applyVolumes, engine, prefs, toast, setNivel }) {
  const phrase = createPhrase($('l-phrase'));
  const timeline = createTimeline($('l-timeline'));
  createTabs($('l-tabs'));
  let follower = createFollower();
  const genre = () => prefs.genero ?? 'salsa';
  const level = () => (genre() === 'salsa' ? prefs.nivel : genre()); // qué toca la campana
  let input = null, token = null, frame, wake = null, hush = 0;
  let delay = null, delayAt = 0, last = 0, clearAt = 0;

  const status = (text, cue = false) => {
    if ($('l-status').textContent !== text) $('l-status').textContent = text;
    $('l-status').classList.toggle('cue', cue);
  };
  // Entre programar un sonido y que el micrófono lo oiga. Con audífonos no se oye y se calcula.
  const round = () => delay ?? engine.latency + (prefs.inputLag ?? 0.04);
  // Instante del micrófono que se está oyendo ahora.
  const heardNow = () => engine.now - engine.latency + round();

  function render() {
    $('l-go').textContent = input ? 'Parar' : 'Empezar a escuchar';
    $('l-go').classList.toggle('soft', !!input);
    $('l-tools').hidden = $('l-rhythm').hidden = !input || !follower.line;
    $('l-wait').hidden = !$('l-rhythm').hidden;
    $('l-hint').hidden = !!input;
    $('l-count').parentElement.hidden = !input;
    $('l-bell').checked = prefs.liveBell !== false;
    $('l-voice').checked = prefs.liveVoice !== false;
    document.querySelectorAll('[name=l-nivel]').forEach((i) => { i.checked = i.value === prefs.nivel; });
    const salsa = genre() === 'salsa';
    document.querySelectorAll('[name=l-genero]').forEach((i) => { i.checked = i.value === genre(); });
    $('l-niveles').hidden = !salsa;
    $('l-five').hidden = $('l-note').hidden = salsa;
    const marks = lane('campana', { nivel: level() });
    const on = !!(input && follower.line), words = salsa && prefs.nivel !== 'boca';
    phrase.draw(on && words ? marks : null);
    $('l-timeline').hidden = !on || words;
    timeline.draw([{ name: 'Campana', marks }], bellLabel(marks));
    if (follower.line) $('l-bpm').textContent = `${Math.round(60 / follower.line.T)} BPM`;
  }

  // Vuelve a programar desde ya con la línea de tiempos vigente.
  function refresh() {
    engine.silence();
    last = engine.now;
  }

  function schedule() {
    const { line } = follower;
    if (!input || !line || follower.quiet) return;
    const horizon = engine.now + (document.hidden ? 2.5 : 0.3);
    const shift = round() + (prefs.nudge ?? 0);
    last = Math.max(last, engine.now);
    const half = line.T / 2;
    // Corchea k: suena en line.t + (k / 2 - line.beat) * line.T, en el reloj del micrófono.
    let k = Math.ceil(2 * (line.beat + (last + 0.3 * half + shift - line.t) / line.T));
    for (let guard = 0; guard < 64; guard++, k++) {
      const when = line.t + (k / 2 - line.beat) * line.T - shift;
      if (when > horizon) break;
      last = when;
      const step = ((k % 16) + 16) % 16;
      const events = [
        ...(prefs.liveBell !== false ? eventsAt(0, step, ['campana'], { nivel: level(), clave: '2-3' }) : []),
        ...(prefs.liveVoice !== false ? voiceAt(step) : []),
      ];
      for (const e of events) engine.playAt(e, when);
    }
  }

  function draw() {
    frame = requestAnimationFrame(draw);
    if (!follower.line || follower.quiet) { $('l-count').textContent = '·'; return; }
    const beat = follower.beatAt(heardNow());
    $('l-count').textContent = Math.floor(beat) + 1;
    $('l-count').parentElement.classList.toggle('strong', Math.floor(beat) % 4 === 0);
    phrase.show(Math.floor(beat * 2));
    timeline.show(Math.floor(beat * 2));
  }

  function onHeard(heard, end) {
    if (heard.delay !== null) {
      delay = heard.delay;
      delayAt = end;
      // Lo que tarda el micrófono sirve después, cuando se usen audífonos.
      prefs.inputLag = Math.min(0.2, Math.max(0, delay - engine.latency));
    } else if (end - delayAt > FAR) delay = null;
    if (heard.found) heard.found.tail.t += end;
    const was = follower.quiet;
    const news = follower.feed(heard.found, end);
    if (news === 'encontrado' || news === 'movido' || (was && !follower.quiet)) {
      refresh();
      phrase.reset();
      clearAt = end + 6;
      if (news === 'movido') toast('Me corregí: el 1 va aquí. Si no, márcalo otra vez');
    } else if (!was && follower.quiet) refresh();
    if (news === 'encontrado' || news === 'perdido') render();
    if (follower.line) $('l-bpm').textContent = `${Math.round(60 / follower.line.T)} BPM`;
    hush = heard.quiet ? hush + 1 : 0;
    if (follower.line && follower.quiet) status('La canción cambió. Me estoy acomodando…');
    else if (follower.line) status(end < clearAt ? '¡Ya la tengo! Vamos' : 'Te sigo el paso', end < clearAt);
    else if (hush >= 2) status('No oigo música. Acerca el celular al parlante.');
    else status('Escuchando… busco el ritmo y el 1');
    schedule();
  }

  const stayAwake = async () => {
    try { wake = await navigator.wakeLock?.request('screen'); } catch { /* sin permiso o sin batería */ }
  };

  async function start() {
    const mine = (token = {});
    $('l-go').disabled = true;
    try {
      await engine.unlock();
      engine.silence();
      applyVolumes();
      await engine.voicesReady;
      const opened = await openLive(engine.ctx, engine.output, {
        genre: genre(),
        onHeard,
        onTick: schedule,
        onEnd() { stop(); status('El celular apagó el micrófono. Toca «Empezar a escuchar» otra vez.'); },
      });
      if (token !== mine) { opened.stop(); return; }
      input = opened;
    } catch (error) {
      console.error(error);
      if (token === mine) status(error.name === 'NotAllowedError' ? 'La app necesita permiso para usar el micrófono.' : 'No pude usar el micrófono.');
      return;
    } finally {
      $('l-go').disabled = false;
    }
    follower = createFollower(genre());
    delay = null;
    last = hush = 0;
    status('Escuchando… busco el ritmo y el 1');
    stayAwake();
    if (navigator.mediaSession && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title: 'Modo escucha', artist: 'Campana' });
    render();
    draw();
  }

  function stop() {
    token = null;
    if (!input) return;
    input.stop();
    input = null;
    cancelAnimationFrame(frame);
    engine.silence();
    follower.reset();
    wake?.release().catch(() => {});
    wake = null;
    if (navigator.mediaSession) navigator.mediaSession.metadata = null;
    status('Pon música y toca el botón');
    render();
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden && input) stayAwake(); });
  $('l-go').onclick = () => (input ? stop() : start());
  $('l-one').addEventListener('pointerdown', (e) => {
    follower.oneAt(heardNow() - (performance.now() - e.timeStamp) / 1000);
    refresh();
    toast('Listo, ese es el 1');
  });
  document.querySelectorAll('[data-live-shift]').forEach((b) => { b.onclick = () => { follower.shift(+b.dataset.liveShift); refresh(); }; });
  document.querySelectorAll('[data-live-nudge]').forEach((b) => {
    b.onclick = () => {
      prefs.nudge = Math.round(((prefs.nudge ?? 0) + +b.dataset.liveNudge) * 1000) / 1000;
      refresh();
      toast(prefs.nudge ? `${Math.abs(prefs.nudge * 1000)} milésimas ${prefs.nudge > 0 ? 'antes' : 'después'}` : 'Sin ajuste');
    };
  });
  $('l-five').onclick = () => { follower.shift(4); refresh(); };
  document.querySelectorAll('[name=l-genero]').forEach((i) => {
    i.onchange = async () => {
      prefs.genero = i.value;
      const was = !!input;
      stop();
      render();
      if (was) await start();
    };
  });
  $('l-again').onclick = () => { follower.reset(); refresh(); render(); status('Escuchando… busco el ritmo y el 1'); };
  $('l-bell').onchange = (e) => { prefs.liveBell = e.target.checked; refresh(); };
  $('l-voice').onchange = (e) => { prefs.liveVoice = e.target.checked; refresh(); };
  document.querySelectorAll('[name=l-nivel]').forEach((i) => { i.onchange = () => { setNivel(i.value); refresh(); render(); }; });

  return {
    stop,
    open() { status('Pon música y toca el botón'); render(); },
  };
}
