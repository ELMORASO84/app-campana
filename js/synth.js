// Síntesis de los instrumentos: cada sonido se calcula una vez y se reproduce como muestra.
// Son funciones puras (sin Web Audio) para poder probarlas fuera del navegador.

// partials: [frecuencia Hz, nivel, caída en segundos]
function render(rate, seconds, { partials = [], drop = 0, noise, attack = 0.001 }) {
  const n = Math.floor(rate * seconds);
  const out = new Float32Array(n);
  for (const [freq, level, decay] of partials) {
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / rate;
      phase += (2 * Math.PI * freq * (1 + drop * Math.exp(-t / 0.02))) / rate;
      out[i] += Math.sin(phase) * level * Math.exp(-t / decay);
    }
  }
  if (noise) {
    // Ruido filtrado con un resonador simple. Semilla fija: suena igual en todos los equipos.
    const { freq, q = 2, level, decay } = noise;
    let seed = 12345, low = 0, band = 0;
    const f = 2 * Math.sin((Math.PI * Math.min(freq, rate / 6.5)) / rate);
    for (let i = 0; i < n; i++) {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      const white = seed / 0x3fffffff - 1;
      low += f * band;
      band += f * (white - low - band / q);
      out[i] += band * level * Math.exp(-i / rate / decay);
    }
  }
  let peak = 0;
  const fade = Math.floor(rate * 0.005);
  for (let i = 0; i < n; i++) {
    out[i] *= Math.min(1, i / rate / attack) * Math.min(1, (n - 1 - i) / fade);
    peak = Math.max(peak, Math.abs(out[i]));
  }
  for (let i = 0; i < n; i++) out[i] *= 0.9 / peak;
  return out;
}

const RECIPES = {
  // Boca: grave, llena y con cola. Cuerpo: aguda, seca y corta.
  boca: [0.7, {
    partials: [[418, 1, 0.16], [604, 0.75, 0.13], [1130, 0.45, 0.08], [1745, 0.3, 0.05], [2690, 0.16, 0.03]],
    noise: { freq: 2400, level: 0.5, decay: 0.006 },
  }],
  cuerpo: [0.2, {
    partials: [[905, 1, 0.03], [1410, 0.8, 0.025], [2280, 0.5, 0.018], [3420, 0.3, 0.012]],
    noise: { freq: 3800, level: 0.6, decay: 0.005 },
  }],
  clave: [0.2, { partials: [[2480, 1, 0.032], [4980, 0.15, 0.012]], noise: { freq: 3000, level: 0.2, decay: 0.003 } }],
  conga: [0.5, { partials: [[208, 1, 0.13], [398, 0.25, 0.06]], drop: 0.12, noise: { freq: 900, level: 0.3, decay: 0.01 } }],
  quemado: [0.2, { partials: [[330, 0.5, 0.03], [890, 0.4, 0.02]], drop: 0.1, noise: { freq: 1900, q: 1.2, level: 1, decay: 0.03 } }],
  palma: [0.15, { partials: [[165, 1, 0.03]], noise: { freq: 600, level: 0.6, decay: 0.015 } }],
  macho: [0.25, { partials: [[520, 1, 0.05], [930, 0.3, 0.025]], drop: 0.08, noise: { freq: 2000, level: 0.4, decay: 0.008 } }],
  hembra: [0.35, { partials: [[330, 1, 0.09], [610, 0.25, 0.04]], drop: 0.1, noise: { freq: 1200, level: 0.3, decay: 0.01 } }],
  cascara: [0.12, { partials: [[1650, 0.5, 0.014], [2930, 0.5, 0.012]], noise: { freq: 4200, q: 1.5, level: 0.9, decay: 0.012 } }],
  // Bajo en Do2 (MIDI 36); los armónicos lo hacen audible en el parlante del celular.
  bajo: [0.6, { partials: [[65.41, 1, 0.28], [130.8, 0.8, 0.22], [196.2, 0.4, 0.14], [261.6, 0.2, 0.09]], attack: 0.006 }],
  // Do4 (MIDI 60)
  piano: [0.7, { partials: [[261.6, 1, 0.3], [523.3, 0.6, 0.2], [785.5, 0.35, 0.13], [1048, 0.2, 0.09], [1312, 0.1, 0.06]], noise: { freq: 1800, level: 0.12, decay: 0.006 }, attack: 0.002 }],
  // Do5 (MIDI 72)
  melodia: [0.7, { partials: [[523.3, 1, 0.3], [1046.5, 0.7, 0.26], [1569.8, 0.45, 0.2], [2093, 0.25, 0.15], [2616, 0.12, 0.1]], attack: 0.02 }],
  pulso: [0.08, { partials: [[1000, 1, 0.012]] }],
  pulsoFuerte: [0.1, { partials: [[1500, 1, 0.018]] }],
};

// Nota MIDI a la que está afinada cada muestra melódica.
export const BASE_NOTE = { bajo: 36, piano: 60, melodia: 72 };
export const SOUND_NAMES = Object.keys(RECIPES);
export const renderSound = (name, rate) => render(rate, ...RECIPES[name]);
