// Cuadrícula de tiempos de una grabación, armada con los toques de la persona.
// Ancla: { t: segundo de la canción, T: segundos por tiempo, beat: 0-7 (0 = el 1) }.

export const MIN_TAPS = 8;

// Ajusta una recta a los toques. Acepta que se marque cada tiempo o uno sí y uno no.
export function fitTaps(times) {
  if (times.length < MIN_TAPS) return null;
  const gaps = times.slice(1).map((t, i) => t - times[i]).sort((a, b) => a - b);
  const gap = gaps[gaps.length >> 1];
  if (!(gap > 0.15)) return null;
  const index = [0];
  for (let i = 1; i < times.length; i++) index.push(index[i - 1] + Math.round((times[i] - times[i - 1]) / gap));
  const n = times.length;
  const mx = index.reduce((a, b) => a + b, 0) / n;
  const my = times.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0;
  index.forEach((x, i) => { sxy += (x - mx) * (times[i] - my); sxx += (x - mx) ** 2; });
  if (!sxx) return null;
  let T = sxy / sxx;
  const t = my - T * mx;
  const rms = Math.sqrt(index.reduce((sum, x, i) => sum + (times[i] - t - T * x) ** 2, 0) / n);
  if (rms > T * 0.15) return null;
  // La salsa va más o menos entre 125 y 250 tiempos por minuto.
  while (60 / T < 125) T /= 2;
  while (60 / T > 250) T *= 2;
  return { t, T };
}

function local(anchors, t) {
  let i = anchors.length - 1;
  while (i > 0 && anchors[i].t > t) i--;
  const a = anchors[i];
  const next = anchors[i + 1];
  if (!next) return { ...a };
  const beats = Math.max(1, Math.round((next.t - a.t) / a.T));
  return { ...a, T: (next.t - a.t) / beats };
}

// Tiempo (con decimales) entre 0 y 8.
export function beatAt(anchors, t) {
  const a = local(anchors, t);
  return (((a.beat + (t - a.t) / a.T) % 8) + 8) % 8;
}

export function addAnchor(anchors, fit) {
  const beat = anchors.length ? Math.round(beatAt(anchors, fit.t)) % 8 : 0;
  return [...anchors.filter((a) => Math.abs(a.t - fit.t) > 8), { ...fit, beat }].sort((a, b) => a.t - b.t);
}

// Corre la cuenta desde el ancla vigente en adelante.
export function shift(anchors, t, beats) {
  let from = anchors.length - 1;
  while (from > 0 && anchors[from].t > t) from--;
  return anchors.map((a, i) => (i < from ? a : { ...a, beat: (((a.beat + beats) % 8) + 8) % 8 }));
}

// whole: corre también lo que ya sonó.
export const markOne = (anchors, t, whole) => shift(anchors, whole ? -Infinity : t, -Math.round(beatAt(anchors, t)));

// Cambia la velocidad en «bpm» sin mover lo que suena en el segundo t.
export function speedUp(anchors, t, bpm) {
  const now = 60 / local(anchors, t).T;
  const f = now / Math.min(260, Math.max(60, now + bpm));
  return anchors.map((a) => ({ ...a, t: t + (a.t - t) * f, T: a.T * f }));
}

// Número de la vuelta de 8 tiempos que va en t, contando desde la primera ancla.
export function lapAt(anchors, t) {
  let at = anchors[0].beat;
  let i = 0;
  for (; i + 1 < anchors.length && anchors[i + 1].t <= t; i++) {
    const a = anchors[i], next = anchors[i + 1];
    const end = at + Math.max(1, Math.round((next.t - a.t) / a.T));
    // Si el 1 se corrió entre una y otra, se acomoda a lo más cercano.
    at = end + ((((next.beat - end + 4) % 8) + 8) % 8) - 4;
  }
  return Math.floor((at + (t - anchors[i].t) / local(anchors, t).T + 0.05) / 8);
}

// Siguiente corchea después de t: { time, step }
export function nextStep(anchors, t) {
  const { T } = local(anchors, t);
  const pos = beatAt(anchors, t) * 2;
  const n = Math.floor(pos + 0.02) + 1;
  return { time: t + ((n - pos) * T) / 2, step: n % 16 };
}

export const inChorus = (marks, t) => {
  let on = false;
  for (const m of marks) if (m.t <= t) on = m.coro;
  return on;
};

export function addMark(marks, t, coro) {
  return [...marks.filter((m) => Math.abs(m.t - t) > 3), { t, coro }].sort((a, b) => a.t - b.t);
}

export function videoId(text) {
  const m = /(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^\s#]*&)?v=|embed\/|shorts\/|live\/))([\w-]{11})(?![\w-])/.exec(text ?? '');
  return m ? m[1] : null;
}

const round = (x, d) => Math.round(x * 10 ** d) / 10 ** d;

// Las marcas viajan dentro del enlace compartido.
export function encodeSong({ id, anchors, marks, clave, heard, genre = 'salsa' }) {
  const data = [id, clave, anchors.map((a) => [round(a.t, 3), round(a.T, 5), a.beat]), marks.map((m) => [round(m.t, 2), +m.coro]), +!!heard, genre];
  return btoa(JSON.stringify(data)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
}

export function decodeSong(text) {
  try {
    const [id, clave, anchors, marks, heard, genre = 'salsa'] = JSON.parse(atob(text.replaceAll('-', '+').replaceAll('_', '/')));
    const nums = [...anchors.flat(), ...marks.flat()];
    if (!/^[\w-]{11}$/.test(id) || !['2-3', '3-2', ''].includes(clave) || !nums.every(Number.isFinite)
      || !['salsa', 'bachata', 'merengue'].includes(genre) || !anchors.length || anchors.some((a) => !(a[1] > 0.1 && a[1] < 2))) return null;
    return {
      id, clave, heard: heard === 1, genre,
      anchors: anchors.map(([t, T, beat]) => ({ t, T, beat })),
      marks: marks.map(([t, coro]) => ({ t, coro: !!coro })),
    };
  } catch {
    return null;
  }
}

// Deja solo las anclas necesarias: las que se pueden calcular con sus vecinas sobran.
export function thin(anchors, tol = 0.012) {
  if (anchors.length < 3) return anchors;
  // Cuántos pulsos van desde la primera ancla, contados de una en una.
  let n = 0;
  const count = anchors.map((a, i) => (i ? (n += Math.max(1, Math.round((a.t - anchors[i - 1].t) / anchors[i - 1].T))) : 0));
  const pace = (i, j) => (anchors[j].t - anchors[i].t) / (count[j] - count[i]);
  const keep = [0];
  for (let to = 2; to < anchors.length; to++) {
    const from = keep.at(-1), a = anchors[from], T = pace(from, to);
    for (let m = from + 1; m <= to; m++) {
      const beats = count[m] - count[from];
      if (Math.abs(a.t + beats * T - anchors[m].t) > tol || (a.beat + beats - anchors[m].beat) % 8 !== 0) {
        keep.push(to - 1);
        break;
      }
    }
  }
  keep.push(anchors.length - 1);
  return keep.map((i, k) => ({ ...anchors[i], T: k + 1 < keep.length ? pace(i, keep[k + 1]) : anchors[i].T }));
}

// Agrega al final la velocidad recién oída, sin mover de lugar el 1. Si no pega con lo que venía, no la usa.
export function extend(anchors, { t, T, beat }) {
  const now = beatAt(anchors, t);
  const off = ((beat - now + 12) % 8) - 4;
  const step = Math.round(off * 2) / 2;
  if (Math.abs(Math.log2(T / anchors.at(-1).T)) > 0.06) return anchors;
  const label = (((beat - step) % 8) + 8) % 8;
  return [...anchors, { t, T, beat: label }];
}
