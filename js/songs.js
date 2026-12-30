// Canciones originales de la app. Todas van en clave 2-3 y repiten una vuelta de 4 acordes
// (dos ciclos). Melodías: [paso 0-31, nota MIDI, ...].
import { bassNote, eventsAt } from './patterns.js';

export const SONGS = [
  {
    id: 'primera', name: 'Mi primera campana', bpm: 75, speed: 'Muy lenta',
    roots: [36, 41, 43, 36], chords: [[60, 64, 67], [60, 65, 69], [59, 62, 67], [60, 64, 67]],
    verso: [2, 76, 4, 79, 6, 76, 8, 77, 11, 81, 14, 77, 18, 74, 20, 79, 22, 77, 24, 76, 27, 72],
    coro: [0, 79, 3, 79, 6, 81, 8, 81, 10, 79, 12, 77, 16, 74, 19, 77, 22, 79, 24, 76, 26, 74, 28, 72],
  },
  {
    id: 'vecina', name: 'La vecina baila', bpm: 95, speed: 'Lenta',
    roots: [33, 38, 40, 33], chords: [[57, 60, 64], [57, 62, 65], [56, 62, 64], [57, 60, 64]],
    verso: [2, 72, 3, 74, 4, 76, 8, 77, 11, 74, 18, 71, 20, 74, 22, 76, 24, 72, 27, 69],
    coro: [0, 76, 2, 76, 3, 76, 6, 77, 10, 77, 12, 74, 16, 76, 18, 74, 19, 71, 22, 74, 24, 72, 28, 69],
  },
  {
    id: 'esquina', name: 'Esquina caliente', bpm: 130, speed: 'Media',
    roots: [43, 41, 39, 38], chords: [[58, 62, 67], [57, 60, 65], [58, 63, 67], [57, 60, 66]],
    verso: [2, 74, 4, 70, 6, 74, 8, 72, 11, 69, 14, 72, 18, 67, 20, 70, 22, 67, 24, 66, 28, 69],
    coro: [0, 79, 3, 79, 6, 77, 8, 77, 11, 77, 14, 75, 16, 75, 19, 75, 22, 74, 24, 74, 26, 72, 27, 69, 28, 66],
  },
];

export const VERSO = ['clave', 'congas', 'cascara', 'bongo', 'bajo'];
export const CORO = ['clave', 'congas', 'cascara', 'bajo'];

export const SONG_SECTIONS = [
  { name: 'Introducción', cycles: 2, channels: ['clave', 'congas', 'bongo'], piano: true },
  { name: 'Verso', cycles: 4, channels: VERSO, piano: true, melody: 'verso' },
  { name: 'Coro', cycles: 4, channels: CORO, piano: true, melody: 'coro', play: true },
  { name: 'Verso', cycles: 4, channels: VERSO, piano: true, melody: 'verso' },
  { name: 'Coro', cycles: 4, channels: CORO, piano: true, melody: 'coro', play: true },
];

// Para practicar sin descanso: después de la introducción se toca todo.
export const songSections = (parte) => (parte === 'coro'
  ? SONG_SECTIONS
  : SONG_SECTIONS.map((s, i) => (i ? { ...s, play: true } : s)));

// Montuno de piano en 2-3: a tiempo en el lado de dos, sincopado en el de tres.
// O = octava, A = acorde. Los pasos 7 y 15 adelantan el acorde que viene.
const PIANO = 'O.AO.A.O.A.O.A.O';

export function songEvents(song, cycle, step, section, options) {
  const channels = section.channels.filter((c) => c !== 'bajo');
  const out = eventsAt(cycle, step, channels, { ...options, clave: '2-3' });
  if (section.channels.includes('bajo')) {
    const note = bassNote(cycle, step, song.roots);
    if (note !== null) out.push({ channel: 'bajo', sound: 'bajo', gain: 1, note });
  }
  if (section.piano && PIANO[step] !== '.') {
    const bar = cycle * 2 + (step >= 8 ? 1 : 0) + (step % 8 === 7 ? 1 : 0);
    const [low, mid, high] = song.chords[bar % 4];
    const notes = PIANO[step] === 'O' ? [low, low + 12] : [mid, high];
    for (const note of notes) out.push({ channel: 'piano', sound: 'piano', gain: 0.8, note });
  }
  const tune = song[section.melody];
  if (tune) {
    const at = (cycle % 2) * 16 + step;
    for (let i = 0; i < tune.length; i += 2) {
      if (tune[i] === at) out.push({ channel: 'melodia', sound: 'melodia', gain: 1, note: tune[i + 1] });
    }
  }
  return out;
}
