import { STEPS, eventsAt, lane } from './patterns.js';
import { judgeEntry, judgeOnes, judgePattern, median, nearest } from './judge.js';

const TAPS = 6;
const INFO = {
  uno: {
    title: 'Halla el 1',
    text: 'La música arranca en cualquier punto y sin cuenta. Escucha un rato y toca la campana cada vez que sientas el 1.',
    idle: 'Pulsa ▶ y escucha',
  },
  cuenta: {
    title: 'Cuenta 8 y entra',
    text: 'Oyes una vuelta de 8 tiempos. En el siguiente 1 entras tú y tocas cuatro vueltas.',
    idle: 'Pulsa ▶ y cuenta en voz alta',
    intro: 1, play: 4,
  },
  coro: {
    title: 'Del verso al coro',
    text: 'Suena el verso: bongó, cáscara y campana quieta. Cuando el coro llega, el bongó se calla y entras tú en el 1.',
    idle: 'Pulsa ▶ y espera la señal',
    intro: 4, play: 4,
  },
};

const ms = (s) => Math.round(Math.abs(s) * 1000);

export function createExercises({ $, engine, prefs, save, run, stop, showCount, flashMark, clearLab }) {
  let current = 'uno';
  let active = null; // { type, hits: [{ time, zone }], demo }

  const status = (text, cue = false) => {
    if ($('ex-status').textContent !== text) $('ex-status').textContent = text;
    $('ex-status').classList.toggle('cue', cue);
  };
  const result = (title, lines, taps) => {
    const box = $('ex-result');
    box.replaceChildren(Object.assign(document.createElement('h3'), { textContent: title }));
    if (taps) {
      box.append(Object.assign(document.createElement('p'), { textContent: 'Tus golpes cayeron en estos tiempos:' }));
      const list = Object.assign(document.createElement('ul'), { className: 'taps' });
      for (const t of taps) list.append(Object.assign(document.createElement('li'), { textContent: t.beat, className: t.ok ? 'ok' : '' }));
      box.append(list);
    }
    for (const line of lines) box.append(Object.assign(document.createElement('p'), { textContent: line }));
    box.hidden = false;
    box.scrollIntoView({ block: 'nearest' });
  };
  const hideCount = (hidden) => $('stage').classList.toggle('sin-cuenta', hidden);
  // El nivel "solo boca" o "completa" se elige en Practicar.
  const levelNote = () => (prefs.nivel === 'boca'
    ? ' Solo boca: 1, 3, 5 y 7.'
    : ' Patrón completo: boca en 1, 3, 5, 7 y dos golpes de cuerpo entre cada una.');

  function show() {
    const info = INFO[current];
    $('ex-title').textContent = info.title;
    $('ex-text').textContent = info.text + (info.play ? levelNote() : '');
    $('ex-demo-row').hidden = !info.play;
    status(info.idle);
    $('ex-result').hidden = true;
    hideCount(current === 'uno');
  }

  const begin = (type, extra) => {
    $('ex-result').hidden = true;
    engine.setMix({});
    active = { type, hits: [], ...extra };
  };

  function startOne() {
    begin('uno');
    hideCount(true);
    status(`Toca en cada 1. Faltan ${TAPS}`);
    return engine.start({
      startStep: Math.floor(Math.random() * STEPS),
      source: (c, s) => eventsAt(c, s, ['congas', 'cascara', 'bajo', 'clave'], prefs),
    });
  }

  function finishOne() {
    const taps = judgeOnes(active.hits.map((h) => h.time), engine.log, engine.stepDuration);
    stop();
    const good = taps.filter((t) => t.ok).length;
    const fives = taps.filter((t) => t.beat === 5).length;
    const ones = taps.filter((t) => t.beat === 1).length;
    status(INFO.uno.idle);
    let advice;
    if (good >= TAPS - 1) advice = 'Ya sientes el 1. Sube la velocidad y repite.';
    else if (fives > TAPS / 2) advice = 'Llevas bien el pulso, pero estás en el 5: media vuelta corrido. Fíjate dónde vuelve a empezar la frase del bajo.';
    else if (ones > TAPS / 2) advice = 'Encontraste el 1, pero el golpe llega un poco corrido. Marca el pulso con el pie antes de tocar.';
    else advice = 'Sigue el «pum-pum» de las congas: justo después llega el 1 o el 5. Prueba más lento.';
    result(`${good} de ${TAPS} en el 1`, [advice], taps);
  }

  function startSong() {
    const info = INFO[current];
    const { intro, play } = info;
    const demo = $('ex-demo').checked;
    begin('cancion', { intro, play, demo, song: current === 'coro' });
    hideCount(false);
    const mine = active;
    return engine.start({
      source(cycle, step) {
        if (cycle >= intro + play) return [];
        let channels;
        if (mine.song) {
          channels = cycle < intro
            ? ['clave', 'congas', 'bajo', 'cascara', 'bongo']
            : ['clave', 'congas', 'bajo', 'cascara'];
        } else channels = cycle < intro ? ['pulso', 'congas'] : ['congas', 'clave', 'bajo'];
        if (mine.song && cycle === intro - 1 && step >= 8) channels.push('pulso');
        if (demo && cycle >= intro) channels.push('campana');
        return eventsAt(cycle, step, channels, prefs);
      },
      onStep({ cycle, step }) {
        // Medio tiempo extra al final para recibir el último golpe.
        if (cycle > intro + play || (cycle === intro + play && step >= 1)) return finishSong();
        if (cycle === intro + play) return undefined;
        showCount(step);
        const beat = Math.floor(step / 2) + 1;
        if (cycle < intro - 1) status(`Verso: espera. Vuelta ${cycle + 1} de ${intro}`);
        else if (cycle === intro - 1) {
          if (step >= 8) status(`¡Prepárate! ${beat}`, true);
          else status(mine.song ? 'Última vuelta del verso' : `Cuenta: ${beat}`);
        } else {
          status(demo ? 'Así suena la campana' : `¡Tocas tú! Vuelta ${cycle - intro + 1} de ${play}`, cycle === intro);
          if (demo) flashMark(lane('campana', prefs)[step]);
        }
        return undefined;
      },
    });
  }

  function finishSong() {
    const { hits, intro, play, demo } = active;
    const steps = engine.log;
    const sd = engine.stepDuration;
    const marks = lane('campana', prefs);
    const targets = steps
      .filter((s) => s.cycle >= intro && s.cycle < intro + play && marks[s.step])
      .map((s) => ({ ...s, zone: prefs.nivel === 'completa' ? (marks[s.step] === 'B' ? 'boca' : 'cuerpo') : null }));
    const entryTime = steps.find((s) => s.cycle === intro && s.step === 0).time;
    stop();
    status(INFO[current].idle);
    if (demo) return result('Ahora tú', ['Apaga «Escuchar el ejemplo» y vuelve a empezar.']);

    const entry = judgeEntry(hits[0]?.time, steps, entryTime, sd);
    const titles = {
      nada: 'No oí tu campana',
      bien: '¡Entraste en el 1!',
      antes: 'Entraste antes de tiempo',
      tarde: 'Entraste en un 1, una vuelta tarde',
      cruzado: 'Entraste cruzado, en el 5',
      fuera: `Entraste en el ${Math.floor((entry.step ?? 0) / 2) + 1}${entry.step % 2 ? ' y' : ''}, no en el 1`,
    };
    const lines = [];
    if (entry.kind === 'nada') lines.push('Toca la boca o el cuerpo de la campana en la pantalla cuando el aviso diga «¡Tocas tú!».');
    else {
      const score = judgePattern(hits, targets, sd);
      lines.push(`Acertaste ${score.good} de ${score.total} golpes${score.extra ? ` y diste ${score.extra} de más` : ''}.`);
      if (entry.kind === 'cruzado') lines.push('El patrón puede sonar bien, pero vas media vuelta corrido. Espera al siguiente 1.');
      else if (entry.kind === 'antes') lines.push('Cuenta completo «5, 6, 7, 8» antes de soltar el primer golpe.');
      if (score.good >= 4 && Math.abs(score.drift) > 0.03) {
        lines.push(score.drift > 0 ? `Vas unos ${ms(score.drift)} ms atrasado: anticipa un poco.` : `Vas unos ${ms(score.drift)} ms adelantado: no corras.`);
      } else if (entry.kind === 'bien' && score.good / score.total > 0.85) lines.push('Muy parejo. Sube 5 BPM y repite.');
    }
    return result(titles[entry.kind], lines);
  }

  // Diez toques sobre un clic constante para medir cuánto tarda el sonido en este equipo.
  function startCalibration() {
    begin('ajuste');
    hideCount(true);
    status('Toca la campana junto con cada clic. Faltan 10', true);
    return engine.start({
      source: (c, s) => (s % 4 === 0 ? [{ channel: 'pulso', sound: 'pulsoFuerte', gain: 1 }] : []),
    });
  }
  function finishCalibration() {
    const clicks = engine.log.filter((s) => s.step % 4 === 0);
    // Los dos primeros toques son para tomar el pulso.
    const errors = active.hits.slice(2).map((h) => nearest(h.time, clicks).error + engine.offset);
    const mid = median(errors);
    const spread = median(errors.map((e) => Math.abs(e - mid)));
    stop();
    show();
    if (spread > 0.06 || Math.abs(mid) > 0.4) {
      result('No salió parejo', ['Los toques quedaron muy separados entre sí. Repite el ajuste siguiendo el clic con calma.']);
      return;
    }
    prefs.offset = engine.offset = mid;
    save();
    result('Listo, ajustado', [`Corregí ${ms(mid)} ms en este celular. Repítelo si cambias de audífonos.`]);
  }

  document.querySelectorAll('[name=ejercicio]').forEach((input) => {
    if (input.checked) current = input.value;
    input.onchange = () => { current = input.value; show(); };
  });
  // Los enlaces de la guía abren su ejercicio.
  document.querySelectorAll('[data-ejercicio]').forEach((link) => {
    link.onclick = () => {
      current = link.dataset.ejercicio;
      document.querySelector(`[name=ejercicio][value=${current}]`).checked = true;
    };
  });
  $('calibrate').onclick = () => run(startCalibration);

  return {
    start: () => (current === 'uno' ? startOne() : startSong()),
    prepare(visible) {
      if (visible) show();
      else hideCount(false);
      clearLab();
    },
    onStop() {
      if (active) status(INFO[current].idle);
      active = null;
    },
    onHit(zone, event) {
      if (!active || !engine.playing) return;
      active.hits.push({ zone, time: engine.heardAt(event) });
      const n = active.hits.length;
      if (active.type === 'uno') {
        if (n >= TAPS) finishOne();
        else status(`Toca en cada 1. Faltan ${TAPS - n}`);
      } else if (active.type === 'ajuste') {
        if (n >= 10) finishCalibration();
        else status(`Toca la campana junto con cada clic. Faltan ${10 - n}`, true);
      }
    },
  };
}
