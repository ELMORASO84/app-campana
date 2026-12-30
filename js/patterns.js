// Un ciclo son 8 tiempos (dos compases) divididos en 16 corcheas.
// Paso 0 = tiempo 1, paso 1 = "y" del 1, paso 2 = tiempo 2 ... paso 15 = "y" del 8.
export const STEPS = 16;

const grid = (text) => {
  const cells = text.replace(/[|\s]/g, '');
  if (cells.length !== STEPS) throw new Error(`Patrón de ${cells.length} pasos: ${text}`);
  return [...cells].map((c) => (c === '.' ? null : c));
};
const flip = (cells) => [...cells.slice(8), ...cells.slice(0, 8)];

const clave32 = grid('x..x..x. | ..x.x...');
// Patrón actual: «boca, una abajo» al abrir el lado de dos y luego tres veces «boca, dos abajo».
const campana23 = grid('B.c.B.cc | B.ccB.cc');
const cascara23 = grid('x.x.xx.x | x.xx.x.x');

export const PATTERNS = {
  clave: { '2-3': flip(clave32), '3-2': clave32 },
  // B = boca (abierto), c = abajo, en el cuerpo (seco)
  campana: {
    boca: grid('B...B... | B...B...'),
    completa: { '2-3': campana23, '3-2': flip(campana23) },
    antigua: grid('B.ccB.cc | B.ccB.cc'), // igual en los dos compases
    // Marcación sencilla del paso, no un toque tradicional.
    bachata: grid('B.c.c.c. | B.c.c.c.'),
    merengue: grid('B.c.B.c. | B.c.B.c.'),
  },
  // s = quemado (slap), o = tono abierto, h = palma y dedos
  congas: grid('hhshhhoo | hhshhhoo'),
  cascara: { '2-3': cascara23, '3-2': flip(cascara23) },
  // Martillo: M = macho acentuado, m = toque suave, H = hembra
  bongo: grid('MmmmMmHm | MmmmMmHm'),
  // q = quinta del acorde actual, r = raíz del acorde siguiente (anticipada)
  bajo: grid('...q..r. | ...q..r.'),
  pulso: grid('1.p.p.p. | p.p.p.p.'),
};

// Vueltas adornadas, en 2-3. Todas dejan quieta la primera mitad y vuelven a caer en el 1.
// Las armó la app para practicar, no son repiques tradicionales con nombre propio.
export const ADORNOS = {
  mezcla: PATTERNS.campana.antigua,
  llamado: grid('B.c.B.cc | B.B.B.B.'),
  remate: grid('B.c.B.cc | B.ccB.BB'),
  corrido: grid('B.c.B.cc | B.ccBccc'),
  conclave: grid('B.c.B.cc | B.cB.cB.'), // bocas en el 5, la «y» del 6 y el 8: el lado de tres de la clave
};

// Raíces MIDI, un acorde por compás: Do, Fa, Sol, Fa.
const ROOTS = [36, 41, 43, 41];

export function bassNote(cycle, step, roots = ROOTS) {
  const bar = cycle * 2 + (step >= 8 ? 1 : 0);
  const kind = PATTERNS.bajo[step];
  const root = roots[bar % 4];
  if (kind === 'q') return root > 41 ? root - 5 : root + 7;
  if (kind === 'r') return roots[(bar + 1) % 4];
  return null;
}

const NAMES = {
  mezcla: 'Cambia la vuelta', llamado: 'El llamado, cuatro bocas', remate: 'El remate, boca y boca',
  corrido: 'El corrido, tres abajo', conclave: 'Bocas con la clave',
};
const mod = (n, m) => ((n % m) + m) % m;

// En las canciones se adorna una de cada cuatro vueltas, y los adornos se turnan.
// { name, marks, half: paso donde empieza el compás que cambia } o null si esa vuelta es normal.
export function adornoAt(lap, { clave = '2-3', nivel = 'completa' } = {}) {
  if (mod(lap, 4) !== 3 || !['boca', 'completa', 'antigua'].includes(nivel)) return null;
  // Tocando solo boca sirven los que cambian las bocas.
  const ids = nivel === 'boca' ? ['llamado', 'remate', 'conclave'] : Object.keys(NAMES);
  const id = ids[mod(Math.floor(lap / 4), ids.length)];
  const base = lane('campana', { nivel, clave: '2-3' });
  let marks = [...base.slice(0, 8), ...ADORNOS[id].slice(8)];
  if (id === 'mezcla') marks = nivel === 'antigua' ? PATTERNS.campana.completa['2-3'] : ADORNOS.mezcla;
  if (nivel === 'boca') marks = marks.map((m) => (m === 'B' ? m : null));
  const half = id === 'mezcla' ? 0 : 8;
  return clave === '3-2' ? { name: NAMES[id], marks: flip(marks), half: 8 - half } : { name: NAMES[id], marks, half };
}

// El adorno vigente o el que sigue. phase: 'ahora', 'ya' (en la próxima vuelta) o 'luego'.
export function nextAdorno(lap, options) {
  const wait = 3 - mod(lap, 4);
  const next = adornoAt(lap + wait, options);
  return next && { ...next, phase: ['ahora', 'ya', 'luego', 'luego'][wait] };
}

export function lane(channel, { clave = '2-3', nivel = 'completa' } = {}) {
  if (channel === 'clave' || channel === 'cascara') return PATTERNS[channel][clave];
  if (channel === 'campana') return nivel === 'completa' ? PATTERNS.campana.completa[clave] : PATTERNS.campana[nivel];
  return PATTERNS[channel];
}

const SOUNDS = {
  clave: { x: ['clave', 1] },
  campana: { B: ['boca', 1], c: ['cuerpo', 0.75] },
  congas: { h: ['palma', 0.3], s: ['quemado', 0.8], o: ['conga', 1] },
  cascara: { x: ['cascara', 0.8] },
  bongo: { M: ['macho', 0.9], m: ['macho', 0.28], H: ['hembra', 0.9] },
  pulso: { 1: ['pulsoFuerte', 1], p: ['pulso', 0.7] },
};

// Todo lo que suena en un paso: [{ channel, sound, gain, note? }]
export function eventsAt(cycle, step, channels, options) {
  const out = [];
  for (const channel of channels) {
    if (channel === 'bajo') {
      const note = bassNote(cycle, step);
      if (note !== null) out.push({ channel, sound: 'bajo', gain: 1, note });
      continue;
    }
    const mark = (channel === 'campana' && options?.marks ? options.marks : lane(channel, options))[step];
    if (mark) {
      const [sound, gain] = SOUNDS[channel][mark];
      out.push({ channel, sound, gain });
    }
  }
  return out;
}
