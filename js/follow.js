// Sigue en vivo una canción que suena afuera. Funciones puras: recibe análisis de los últimos
// segundos y mantiene una línea de tiempos que se puede extender hacia adelante.
//
// - El ritmo se corrige poquito a poco con cada análisis.
// - El 1 solo se mueve si varios análisis seguidos dicen lo mismo, para no brincar.
// - Lo que marca la persona es una ayuda: si la app está muy segura de otro 1, lo corrige.
//   Si la persona insiste, se queda con el de ella hasta que cambie la canción.
import { GENRES } from './listen.js';

const wrap = (x, n) => ((((x + n / 2) % n) + n) % n) - n / 2;

export function createFollower(genre = 'salsa') {
  const { sure: SURE, half } = GENRES[genre];
  const turn = half ? 4 : 8; // cada cuántos tiempos se repite lo que se puede reconocer
  let line = null;      // { t, T, beat } vigente
  let doubt = null;     // otro 1 que se está insinuando: { shift, times }
  let misses = 0;
  let hint = false, undone = false, hold = false; // la persona marcó; la app se lo corrigió; la persona insistió
  const marked = () => { hold = undone; hint = true; doubt = null; };
  const beatOf = (l, t) => l.beat + (t - l.t) / l.T;

  return {
    get line() { return line; },
    // Mientras duda es mejor callarse que tocar en el lugar equivocado.
    get quiet() { return !line || !!doubt?.strong; },
    shift(beats) { if (line) { line = { ...line, beat: line.beat + beats }; marked(); } },
    oneAt(t) { if (line) { line = { ...line, beat: line.beat - Math.round(2 * wrap(beatOf(line, t), 8)) / 2 }; marked(); } },
    beatAt: (t) => ((beatOf(line, t) % 8) + 8) % 8,
    reset() { line = doubt = null; misses = 0; hint = undone = hold = false; },
    // found: resultado de analyze con el final en el reloj de quien llama; now: el instante actual.
    // Devuelve 'buscando' | 'encontrado' | 'sigue' | 'movido' | 'perdido'.
    feed(found, now) {
      if (!found || (line && found.sure.uno < SURE.uno / 2)) {
        if (line && ++misses >= 3) { this.reset(); return 'perdido'; }
        return line ? 'sigue' : 'buscando';
      }
      const next = found.tail;
      if (!line) {
        // Con mucha seguridad arranca de una vez; si no, espera a que varios análisis coincidan.
        const { uno, lado } = found.sure;
        const clear = uno > SURE.uno * 1.4 && lado > SURE.lado;
        const same = doubt && Math.abs(wrap(beatOf(next, now) - beatOf(doubt.line, now), turn)) < 0.3;
        const times = uno < SURE.uno ? 0 : same ? doubt.times + 1 : 1;
        if (clear || times >= (lado > SURE.lado ? 2 : 4)) {
          line = next;
          doubt = null;
          misses = 0;
          return 'encontrado';
        }
        doubt = { line: next, times };
        return 'buscando';
      }
      const gap = wrap(beatOf(next, now) - beatOf(line, now), turn);
      const jump = Math.round(gap * 2) / 2; // corcheas completas
      const tempo = next.T / line.T;
      if (Math.abs(Math.log2(tempo)) > 0.08) {
        if (++misses >= 3) { this.reset(); return 'perdido'; } // otra canción
        return 'sigue';
      }
      misses = 0;
      const adjusted = { ...next, beat: next.beat - jump };
      line = adjusted;
      if (jump === 0) { doubt = null; return 'sigue'; }
      if (hold) return 'sigue';
      const strong = found.sure.uno > SURE.uno && found.sure.lado > SURE.lado;
      if (doubt?.jump === jump) doubt = { jump, times: doubt.times + 1, strong: strong && !hint };
      else doubt = { jump, times: 1, strong: strong && !hint };
      if (hint) {
        const certain = found.sure.uno > SURE.uno * 1.2 && found.sure.lado > SURE.lado;
        if (!certain || doubt.times < 5) return 'sigue';
        undone = true;
        hint = false;
      } else if (doubt.times < (strong ? 3 : 5)) return strong ? 'duda' : 'sigue';
      line = next;
      doubt = null;
      return 'movido';
    },
  };
}
