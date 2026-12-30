import { adornoAt, lane, nextAdorno } from './patterns.js';
import { voiceAt } from './engine.js';
import { judgeEntry, judgePattern } from './judge.js';

const ms = (s) => Math.round(Math.abs(s) * 1000);

// Toca una pieza por secciones y evalúa la campana de la persona.
// piece: { sections: [{ name, cycles, play }], nivel, source(cycle, step, section), wait? }
export function perform({ engine, ui, piece, guide, finish }) {
  const { sections, nivel } = piece;
  const plan = sections.flatMap((section) => Array.from({ length: section.cycles }, (_, i) => ({ section, i })));
  const same = lane('campana', { nivel });
  // Golpes de una vuelta. Con adornos cambian de una a otra; null es una vuelta libre.
  // En las canciones los adornos caen en la última vuelta de cada parte.
  const first = plan.findIndex((p) => p.section.play);
  const extra = (cycle) => (piece.adornos && plan[cycle].section.play ? adornoAt(cycle - first, { nivel }) : null);
  const marksAt = (cycle) => (piece.lap ? piece.lap(plan[cycle].i) : extra(cycle)?.marks ?? same);
  function upcoming(cycle) {
    for (let c = cycle; piece.adornos && c < plan.length; c++) {
      if (extra(c)) return { ...nextAdorno(c - first, { nivel }), phase: ['ahora', 'ya'][c - cycle] ?? 'luego' };
    }
    return null;
  }
  const free = (cycle) => !!plan[cycle]?.section.play && !marksAt(cycle);
  const hits = [];

  function end() {
    const steps = engine.log;
    const sd = engine.stepDuration;
    const entryCycle = plan.findIndex((p) => p.section.play);
    const entryTime = steps.find((s) => s.cycle === entryCycle && s.step === 0).time;
    const targets = steps
      .filter((s) => plan[s.cycle]?.section.play && marksAt(s.cycle)?.[s.step])
      .map((s) => ({ ...s, zone: nivel !== 'boca' ? (marksAt(s.cycle)[s.step] === 'B' ? 'boca' : 'cuerpo') : null }));
    if (!hits.length) {
      return finish(guide
        ? { title: 'Así suena', lines: ['Ahora quita la ayuda y toca tú la campana de la pantalla.'], score: null }
        : { title: 'No oí tu campana', lines: ['Cuando el aviso se ponga amarillo, toca la campana de la pantalla.'], score: 0 });
    }
    const entry = judgeEntry(hits[0].time, steps, entryTime, sd);
    // Lo que se inventa en una vuelta libre no cuenta ni a favor ni en contra.
    const loose = steps.filter((s) => s.step === 0 && free(s.cycle)).map((s) => s.time);
    const judged = hits.filter((h) => !loose.some((t) => h.time > t - sd / 2 && h.time < t + 15.5 * sd));
    const score = judgePattern(judged, targets, sd);
    const ratio = score.good / (score.total + score.extra); // golpear sin parar no sirve
    const title = {
      bien: '¡Entraste en el 1!',
      antes: 'Entraste antes de tiempo',
      tarde: 'Entraste una vuelta tarde',
      cruzado: 'Entraste en el 5, no en el 1',
      fuera: `Entraste en el ${Math.floor((entry.step ?? 0) / 2) + 1}, no en el 1`,
    }[entry.kind];
    const lines = [`Acertaste ${score.good} de ${score.total} golpes.`];
    const total = (list) => judgePattern(judged, list, sd);
    if (piece.fill || piece.adornos) {
      const fills = total(targets.filter((t) => plan[t.cycle].i % 4 === 3));
      lines.push(`En los adornos, ${fills.good} de ${fills.total}.`);
    } else if (piece.lap) {
      const back = targets.filter((t) => t.step === 0 && free(t.cycle - 1));
      if (back.length) lines.push(total(back).good === back.length ? 'Después de adornar caíste justo en el 1. ¡Eso es lo importante!' : 'Después de adornar te perdiste del 1. Prueba con un adorno más corto.');
    }
    if (entry.kind === 'cruzado') lines.push('Eso es cruzarse: ibas media vuelta corrido. Espera al siguiente 1.');
    else if (entry.kind === 'antes') lines.push('Cuenta completo «5, 6, 7, 8» antes del primer golpe.');
    else if (score.good >= 4 && Math.abs(score.drift) > 0.03) {
      lines.push(score.drift > 0 ? `Vas un poquito atrasado (${ms(score.drift)} ms).` : `Vas un poquito adelantado (${ms(score.drift)} ms). No corras.`);
    } else if (ratio < 0.6) lines.push('Baja la velocidad con el botón − y repite. Lento también es música.');
    // Sin entrar en el 1 no se aprueba, aunque el resto salga parejo.
    const score100 = Math.round(ratio * 100);
    return finish({ title, lines, score: entry.kind === 'bien' ? score100 : Math.min(score100, 60) });
  }

  return {
    hit(zone, time) {
      hits.push({ zone, time });
    },
    start: () => engine.start({
      source(cycle, step) {
        if (cycle >= plan.length) return [];
        const { section, i } = plan[cycle];
        const events = piece.source(cycle, step, section);
        const next = plan[cycle + 1]?.section;
        const add = (sound, channel, gain) => events.push({ sound, channel, gain });
        // Cuatro clics de aviso antes de cada entrada.
        if (next?.play && !section.play && i === section.cycles - 1 && step >= 8 && step % 2 === 0) add('pulso', 'pulso', 1);
        const mark = marksAt(cycle)?.[step];
        if (mark && (section.bell || (guide && section.play))) add(mark === 'B' ? 'boca' : 'cuerpo', 'campana', mark === 'B' ? 1 : 0.75);
        if (piece.voice?.()) events.push(...voiceAt(step));
        return events;
      },
      onStep({ cycle, step }) {
        // Una corchea extra al final para recibir el último golpe.
        if (cycle >= plan.length) {
          if (cycle > plan.length || step >= 1) end();
          return;
        }
        const { section, i } = plan[cycle];
        const mark = marksAt(cycle)?.[step];
        const turn = !!piece.lap && i % 4 === 3 && (section.play || section.bell);
        if (piece.lap) ui.showLap(turn);
        ui.showStep(step, !!section.play);
        if (piece.adornos) ui.adorno(upcoming(cycle), step);
        const next = plan[cycle + 1]?.section;
        const last = i === section.cycles - 1;
        const beat = Math.floor(step / 2) + 1;
        if (piece.lap && (section.play || section.bell)) {
          const text = turn ? '¡Adorna!' : i % 4 === 2 && step >= 8 ? 'Ya viene el adorno' : `Vuelta normal, ${(i % 4) + 1} de 3`;
          ui.status(section.bell ? `Escucha. ${turn ? '¡Este es el adorno!' : text}` : text, turn);
          if (mark && (section.bell || guide)) ui.flash(mark === 'B' ? 'boca' : 'cuerpo');
        } else if (section.play) {
          const out = next && !next.play && last && step >= 8;
          ui.status(out ? 'Ya casi paras' : `${section.name}: ¡toca!`, !out);
          if (guide && mark) ui.flash(mark === 'B' ? 'boca' : 'cuerpo');
        } else if (last && next?.play) {
          ui.status(step >= 8 ? `Prepárate: ${beat}` : `${section.name}: ya viene tu entrada`, step >= 8);
        } else ui.status(`${section.name}: todavía no toques`);
      },
    }),
  };
}
