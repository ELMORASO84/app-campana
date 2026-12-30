// Escucha una canción y encuentra velocidad, tiempos y dónde va la campana. Funciones puras.
//
// 1. Ataques: cuánta energía nueva aparece en cada instante, en graves, medios y agudos.
// 2. Velocidad: la separación que más se repite entre ataques.
// 3. Tiempos: el camino de tiempos parejos que mejor cae sobre los ataques.
// 4. El 1: se prueban los 16 puntos posibles de la vuelta contra lo que suelen tocar
//    bajo, congas, piano, clave, cáscara y campana en salsa, y gana el que más se parece.

export const RATE = 11025;
const WIN = 512, HOP = 128;
export const FRAME = HOP / RATE;
// El ataque se nota cuando apenas entra en la ventana de análisis; medido con canciones de ritmo conocido.
const LEAD = 0.03;
// Por debajo de esto el resultado es dudoso (también medido).
export const SURE = { uno: 0.9, lado: 0.5 };
const SURE_HALF = { uno: 0.7, lado: 0.5 };

function fftMagnitudes(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, half = len >> 1;
    for (let k = 0; k < half; k++) {
      const wr = Math.cos(ang * k), wi = Math.sin(ang * k);
      for (let i = k; i < n; i += len) {
        const j = i + half;
        const xr = re[j] * wr - im[j] * wi, xi = re[j] * wi + im[j] * wr;
        re[j] = re[i] - xr; im[j] = im[i] - xi;
        re[i] += xr; im[i] += xi;
      }
    }
  }
}

// Graves (bajo), medios bajos (congas), medios (piano, voces) y agudos (clave, cáscara, campana)
const GROUPS = [[40, 180], [180, 420], [420, 1500], [1500, 5200]];
export const BANDS = GROUPS.length;

export function onsets(signal) {
  const frames = Math.max(0, Math.floor((signal.length - WIN) / HOP) + 1);
  const window = Float32Array.from({ length: WIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WIN));
  const edges = [];
  GROUPS.forEach(([lo, hi], g) => {
    const parts = [2, 3, 6, 8][g];
    for (let p = 0; p < parts; p++) {
      const a = Math.round((lo * (hi / lo) ** (p / parts) * WIN) / RATE);
      const b = Math.max(a + 1, Math.round((lo * (hi / lo) ** ((p + 1) / parts) * WIN) / RATE));
      edges.push([a, b, g]);
    }
  });
  let peak = 1e-6;
  for (let i = 0; i < signal.length; i += 7) peak = Math.max(peak, Math.abs(signal[i]));
  const out = GROUPS.map(() => new Float32Array(frames));
  const re = new Float32Array(WIN), im = new Float32Array(WIN);
  let before = new Float32Array(edges.length), now = new Float32Array(edges.length);
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < WIN; i++) { re[i] = (signal[f * HOP + i] / peak) * window[i]; im[i] = 0; }
    fftMagnitudes(re, im);
    edges.forEach(([a, b, g], e) => {
      let sum = 0;
      for (let k = a; k < b; k++) sum += Math.hypot(re[k], im[k]);
      now[e] = Math.log1p((20 * sum) / Math.sqrt(b - a));
      if (f) out[g][f] += Math.max(0, now[e] - before[e]);
    });
    [before, now] = [now, before];
  }
  return out.map(sharpen);
}

// Quita el nivel de fondo y empareja la escala.
function sharpen(x) {
  const r = Math.round(0.4 / FRAME), n = x.length;
  const y = new Float32Array(n);
  let sum = 0, count = 0;
  for (let i = 0; i < Math.min(r, n); i++) { sum += x[i]; count++; }
  let sq = 0;
  for (let i = 0; i < n; i++) {
    if (i + r < n) { sum += x[i + r]; count++; }
    if (i - r > 0) { sum -= x[i - r - 1]; count--; }
    y[i] = Math.max(0, x[i] - sum / count);
    sq += y[i] ** 2;
  }
  const s = Math.sqrt(sq / n) || 1;
  for (let i = 0; i < n; i++) y[i] /= s;
  return y;
}

const mix = (bands, weights) => bands[0].map((_, i) => bands.reduce((a, b, g) => a + b[i] * weights[g], 0));
const at = (x, t) => {
  const p = t / FRAME, i = Math.floor(p);
  return i < 0 || i + 1 >= x.length ? 0 : x[i] + (x[i + 1] - x[i]) * (p - i);
};

// Velocidades posibles, de más a menos probable.
function tempos(nov, [low, high, usual]) {
  const n = nov.length, max = Math.min(n - 1, Math.ceil((8 * 60) / low / FRAME) + 2);
  const ac = new Float32Array(max + 1);
  for (let lag = 1; lag <= max; lag++) {
    let s = 0;
    for (let i = lag; i < n; i++) s += nov[i] * nov[i - lag];
    ac[lag] = s / (n - lag);
  }
  const score = (T) => [[0.5, 0.6], [1, 1], [2, 1], [4, 1], [8, 1]]
    .reduce((sum, [k, w]) => sum + w * at(ac, k * T), 0) * Math.exp(-0.5 * (Math.log2(60 / T / usual) / 0.45) ** 2);
  const all = [];
  for (let bpm = low; bpm < high; bpm += 0.25) all.push({ T: 60 / bpm, s: score(60 / bpm) });
  const peaks = all.filter((c, i) => c.s >= (all[i - 1]?.s ?? 0) && c.s >= (all[i + 1]?.s ?? 0)).sort((a, b) => b.s - a.s);
  const chosen = [];
  for (const c of peaks) if (chosen.every((x) => Math.abs(Math.log2(x.T / c.T)) > 0.04)) chosen.push(c);
  return chosen.slice(0, 3).map((c) => c.T);
}

// Tiempos parejos que siguen a la banda aunque acelere un poco.
function trackBeats(nov, T) {
  const P = T / FRAME, n = nov.length;
  // Un tiempo se apoya también en su mitad, que en salsa casi siempre suena.
  const near = (i) => Math.max(nov[i] ?? 0, 0.8 * (nov[i - 1] ?? 0), 0.8 * (nov[i + 1] ?? 0));
  const local = Float32Array.from({ length: n }, (_, i) => near(i) + 0.5 * near(Math.round(i + P / 2)));
  const total = new Float32Array(n), from = new Int32Array(n).fill(-1);
  const lo = Math.round(P * 0.85), hi = Math.round(P * 1.15);
  for (let i = 0; i < n; i++) {
    let best = -Infinity, arg = -1;
    for (let d = lo; d <= hi && i - d >= 0; d++) {
      const s = total[i - d] - 900 * Math.log(d / P) ** 2;
      if (s > best) { best = s; arg = i - d; }
    }
    total[i] = local[i] + (arg >= 0 ? best : 0);
    from[i] = arg;
  }
  let end = n - 1;
  for (let i = Math.max(0, n - Math.ceil(P)); i < n; i++) if (total[i] > total[end]) end = i;
  const beats = [];
  for (let i = end; i >= 0; i = from[i]) beats.unshift(i * FRAME);
  return beats;
}

// Recta de los últimos tiempos: sirve para adivinar los que vienen. { t, T, i } con i = número del último tiempo.
function ending(beats, count = 16) {
  const from = Math.max(0, beats.length - count), n = beats.length - from;
  const mx = (n - 1) / 2, my = beats.slice(from).reduce((a, b) => a + b, 0) / n;
  let xy = 0, xx = 0;
  for (let k = 0; k < n; k++) { xy += (k - mx) * (beats[from + k] - my); xx += (k - mx) ** 2; }
  return { t: my + mx * (xy / xx), T: xy / xx, i: beats.length - 1 };
}

// Cada tiempo se reemplaza por la recta que pasa por sus vecinos.
function smooth(beats, r = 10) {
  return beats.map((_, i) => {
    const a = Math.max(0, Math.min(i - r, beats.length - 1 - 2 * r)), b = Math.min(beats.length - 1, Math.max(i + r, 2 * r));
    let n = 0, sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (let k = a; k <= b; k++) { n++; sx += k; sy += beats[k]; sxy += k * beats[k]; sxx += k * k; }
    const m = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1);
    return (sy - m * sx) / n + m * i;
  });
}

// Qué suele sonar en cada corchea, con el 1 en el lado de dos de la clave.
const slots = (text) => [...text.replace(/[ |]/g, '')].map((c) => (c === '.' ? 0 : +c / 9));
const center = (v) => {
  const m = v.reduce((a, b) => a + b, 0) / v.length;
  const s = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0)) || 1;
  return v.map((x) => (x - m) / s);
};
const prepare = (bands) => bands.map((list) => list.map(({ w, v }) => ({ w, v: center(v) })));
// bpm: de dónde a dónde puede ir la velocidad, y la más común.
// usual: seguridad con la que suele reconocerse.
// half: los dos compases de la vuelta suenan igual, así que no se puede distinguir el 1 del 5.
export const GENRES = {
  salsa: { bpm: [125, 250, 185], sure: SURE, usual: 2.7, templates: prepare([
  [{ w: 1.3, v: slots('...7..9. | ...7..9.') }], // bajo anticipado
  [{ w: 1.2, v: slots('..4...99 | ..4...99') }], // tonos abiertos de la conga
  [{ w: 0.7, v: slots('9.9..9.9 | .9.9.9.9') }], // piano: a tiempo en el lado de dos, a contratiempo en el de tres
  [
    { w: 1, v: slots('..9.9... | 9..9..9.') }, // clave
    { w: 0.8, v: slots('9.9.99.9 | 9.99.9.9') }, // cáscara
    { w: 1, v: slots('9.5.9.55 | 9.559.55') }, // campana
  ],
]) },
  bachata: { bpm: [95, 185, 132], half: true, sure: SURE_HALF, usual: 1, templates: prepare([
    [{ w: 1.4, v: slots('9...6.6. | 9...6.6.') }], // bajo en 1, 3 y 4
    [{ w: 1.3, v: slots('2.1.2.9. | 2.1.2.9.') }], // el golpe grave del bongó en el 4
    [{ w: 0.5, v: slots('7.4.6.6. | 7.4.6.6.') }], // bongó y guitarra
    [{ w: 0.8, v: slots('9.4.8.5. | 9.4.8.5.') }], // acentos agudos del bongó en 1 y 3
  ]) },
  merengue: { bpm: [105, 200, 148], half: true, sure: SURE_HALF, usual: 1, templates: prepare([
    [{ w: 1.2, v: slots('9...7... | 9...7...') }], // bajo en 1 y 3
    [{ w: 1.4, v: slots('3...2.99 | 3...2.99') }], // tambora: los golpes abiertos que llevan al 1
    [{ w: 0.5, v: slots('6.4.5.55 | 6.4.5.55') }],
    [{ w: 0.8, v: slots('8.65 8.65 | 8.65 8.65') }], // güira: larga, corta, corta
  ]) },
};


// Parecido de una vuelta promedio (BANDS × 16) con el género si el 1 estuviera en r.
function rotationScores(fold, { templates }) {
  const bands = fold.map((f) => center([...f]));
  return Array.from({ length: 16 }, (_, r) => {
    let s = 0;
    templates.forEach((list, b) => {
      for (const { w, v } of list) for (let i = 0; i < 16; i++) s += w * v[i] * bands[b][(i + r) % 16];
    });
    return s;
  });
}

const TAIL = 14; // tiempos con los que se adivina lo que viene
const SECTION = 16; // tiempos por tramo

function sections(bands, beats, genre) {
  const out = [];
  for (let start = 0; start + 16 <= beats.length - 1; start += SECTION) {
    const fold = bands.map(() => new Float32Array(16));
    const end = Math.min(beats.length - 1, start + SECTION);
    for (let i = start; i < end; i++) for (let h = 0; h < 2; h++) {
      const t = beats[i] + ((beats[i + 1] - beats[i]) * h) / 2;
      bands.forEach((x, b) => {
        let m = 0;
        for (let d = -3; d <= 3; d++) m = Math.max(m, at(x, t + d * FRAME));
        fold[b][(2 * i + h) % 16] += m;
      });
    }
    out.push(rotationScores(fold, genre));
  }
  return out;
}

// La canción casi nunca cambia de lugar el 1, pero un corte puede correrlo: cambiar cuesta.
function bestPath(scores) {
  const COST = 4;
  let total = scores[0].slice();
  const back = [];
  for (const row of scores.slice(1)) {
    const top = total.indexOf(Math.max(...total));
    const from = total.map((s, r) => (s >= total[top] - COST ? r : top));
    total = row.map((s, r) => s + Math.max(total[r], total[top] - COST));
    back.unshift(from);
  }
  let r = total.indexOf(Math.max(...total));
  const path = [r];
  for (const from of back) { r = from[r]; path.unshift(r); }
  return path;
}

// Resultado: { bpm, anchors, options, sure: { uno, lado } } o null si no hay un ritmo claro.
// options: corrimientos en corcheas para probar, el mejor primero.
const features = (signal) => {
  if (signal.length < RATE * 10) return null;
  const bands = onsets(signal);
  return { bands, nov: mix(bands, [1, 1, 0.8, 1]) };
};
export const analyze = (signal, name = 'salsa') => read(features(signal), name);

// Prueba los tres ritmos. Siempre propone algo si hay pulso, aunque dude: para eso está sure.
// { genre: el que más se parece, all: { salsa, bachata, merengue } } o null.
export function analyzeAll(signal) {
  const heard = features(signal);
  const all = Object.fromEntries(Object.keys(GENRES).map((name) => [name, read(heard, name, true)]));
  const names = Object.keys(all).filter((name) => all[name]);
  if (!names.length) return null;
  const score = (name) => all[name].sure.uno / GENRES[name].usual;
  return { genre: names.reduce((a, b) => (score(b) > score(a) ? b : a)), all };
}

function read(heard, name, always = false) {
  if (!heard) return null;
  const genre = GENRES[name];
  const { bands, nov } = heard;
  let best = null;
  for (const T of tempos(nov, genre.bpm)) {
    const raw = trackBeats(nov, T);
    if (raw.length < 20) continue;
    const beats = smooth(raw);
    const scores = sections(bands, beats, genre);
    const path = bestPath(genre.half ? scores.map((row) => row.slice(0, 8)) : scores);
    const mean = path.reduce((s, r, i) => s + scores[i][r], 0) / path.length;
    // Qué tanto sobresalen los ataques justo en los tiempos.
    const fit = beats.reduce((s, t) => s + Math.max(at(nov, t - FRAME), at(nov, t), at(nov, t + FRAME)), 0) / beats.length;
    if (!best || mean * Math.sqrt(fit) > best.value) best = { value: mean * Math.sqrt(fit), raw, beats, scores, path, mean, fit };
  }
  if (!best || best.fit < (always ? 0.4 : 0.9)) return null; // no hay pulso
  const { beats, scores, path } = best;
  // Puntaje promedio de correr todo k corcheas respecto a lo elegido.
  const avg = Array.from({ length: 16 }, (_, k) => path.reduce((s, r, i) => s + scores[i][(r + k) % 16], 0) / path.length);
  const options = avg.map((s, k) => ({ k, s })).sort((a, b) => b.s - a.s).map((o) => o.k);
  options.splice(options.indexOf(0), 1);
  // Si los dos compases suenan igual, lo primero que se puede confundir es el 1 con el 5.
  if (genre.half) { options.splice(options.indexOf(8), 1); options.unshift(8); }
  options.unshift(0);
  const elsewhere = Math.max(...avg.filter((_, k) => k % 8 !== 0));
  if (!always && avg[0] - elsewhere < 0.4) return null; // hay pulso, pero nada que se parezca al género
  // En qué tiempo de la vuelta cae el pulso i.
  const label = (i) => (((2 * i - path[Math.min(path.length - 1, Math.floor(i / SECTION))]) % 16) + 16) % 16 / 2;
  const anchors = [];
  for (let i = 0; i + 1 < beats.length; i += 8) {
    const to = Math.min(i + 8, beats.length - 1);
    anchors.push({ t: beats[i] + LEAD, T: (beats[to] - beats[i]) / (to - i), beat: label(i) });
  }
  const tail = ending(best.raw, TAIL);
  return {
    bpm: (60 * (beats.length - 1)) / (beats.at(-1) - beats[0]),
    anchors, options,
    tail: { t: tail.t + LEAD, T: tail.T, beat: label(tail.i) },
    sure: { uno: avg[0] - elsewhere, lado: genre.half ? 9 : avg[0] - avg[8] },
  };
}

// Corre todas las anclas k corcheas: el 1 pasa a estar k corcheas después.
export const rotate = (anchors, k) => anchors.map((a) => ({ ...a, beat: (((a.beat - k / 2) % 8) + 8) % 8 }));

// Silbido corto que se reconoce encima de la música: mide cuánto tarda el celular entre sonar y oírse.
export const CHIRP = 0.06;
export function chirp(rate) {
  const n = Math.round(CHIRP * rate);
  return Float32Array.from({ length: n }, (_, i) => {
    const t = i / rate;
    return Math.sin(2 * Math.PI * (2500 * t + (2500 / (2 * CHIRP)) * t * t)) * Math.sin((Math.PI * i) / n);
  });
}

// Baja la frecuencia de muestreo por pedazos, promediando.
export function createReducer(rate) {
  const ratio = rate / RATE;
  let n = 0, next = ratio, sum = 0, count = 0;
  return (chunk, out) => {
    for (const x of chunk) {
      sum += x; count++; n++;
      if (n >= next) { out.push(sum / count); sum = count = 0; next += ratio; }
    }
  };
}
