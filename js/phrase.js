// El patrón como se cuenta al tocarlo: una entrada que va una sola vez y la vuelta que se repite.
import { STEPS } from './patterns.js';

const el = (tag, cls, ...children) => {
  const node = Object.assign(document.createElement(tag), { className: cls });
  node.append(...children);
  return node;
};
const WORDS = { 1: 'una abajo', 2: 'dos abajo' };

// La entrada va del 1 hasta la boca que cierra «una abajo y boca»; en la forma antigua es solo la primera boca.
export function splitPattern(marks) {
  const strokes = marks.flatMap((mark, step) => (mark ? [{ mark, step }] : []));
  const short = strokes.findIndex((s, i) => s.mark === 'c' && strokes[i - 1]?.mark === 'B' && strokes[(i + 1) % strokes.length].mark === 'B');
  const cut = short < 0 ? 1 : short + 2;
  const loop = [];
  let group = [];
  for (const stroke of [...strokes.slice(cut), ...strokes.slice(0, cut)]) {
    group.push(stroke);
    if (stroke.mark === 'B') { loop.push(group); group = []; }
  }
  return { entry: strokes.slice(0, cut), loop };
}

export function createPhrase(box) {
  let parts = null, nodes = new Map(), state = 'espera', last = -1;

  const dots = (strokes, key) => el('div', 'strokes', ...strokes.map((s) => {
    const node = el('span', '', el('i', `dot ${s.mark}`), el('small', '', s.step % 2 ? 'y' : String(s.step / 2 + 1)));
    nodes.set(`${key}${s.step}`, node);
    return node;
  }));
  const paint = () => {
    box.querySelector('.entry')?.classList.toggle('done', state === 'vuelta');
    box.querySelector('.entry')?.classList.toggle('now', state === 'entrada');
    box.querySelector('.loop')?.classList.toggle('now', state === 'vuelta');
  };

  return {
    // marks: null cuando no aplica (solo boca)
    draw(marks) {
      box.hidden = !marks;
      parts = marks && splitPattern(marks);
      nodes = new Map();
      if (!parts) { box.replaceChildren(); return; }
      const words = parts.entry.map((s, i) => {
        if (s.mark === 'B') return 'boca';
        if (parts.entry[i - 1]?.mark === 'c') return null;
        return WORDS[parts.entry[i + 1]?.mark === 'c' ? 2 : 1];
      }).filter(Boolean).join(', ');
      box.replaceChildren(
        el('div', parts.entry.length > 3 ? 'entry larga' : 'entry', el('p', '', el('strong', '', 'Para empezar'), ' una sola vez'), dots(parts.entry, 'e'), el('p', 'words', words)),
        el('div', 'loop', el('p', '', el('strong', '', 'La vuelta'), ' se repite toda la canción ↻'),
          el('div', 'groups', ...parts.loop.map((g, i) => {
            const node = el('div', 'group', dots(g, 'l'), el('p', 'words', `${WORDS[g.length - 1]} y boca`));
            nodes.set(`g${i}`, node);
            return node;
          }))),
      );
      this.reset();
    },
    // Vuelve a esperar la entrada en el siguiente 1.
    reset() {
      state = 'espera';
      last = -1;
      nodes.forEach((n) => n.classList.remove('now'));
      paint();
    },
    show(step) {
      if (!parts || step === last || step < 0) return;
      last = step;
      const end = parts.entry.at(-1).step;
      if (state === 'espera' && step <= 2) state = 'entrada';
      else if (state === 'entrada' && step > end + 1) state = 'vuelta';
      nodes.forEach((n) => n.classList.remove('now'));
      if (state === 'entrada') nodes.get(`e${step}`)?.classList.add('now');
      if (state === 'vuelta') {
        nodes.get(`l${step}`)?.classList.add('now');
        // Grupo vigente: el primero cuya boca no ha pasado, contando desde el final de la entrada.
        const from = (s) => (s - end - 1 + STEPS) % STEPS;
        const i = parts.loop.findIndex((g) => from(step) <= from(g.at(-1).step) + 1);
        nodes.get(`g${i < 0 ? 0 : i}`)?.classList.add('now');
      }
      paint();
    },
  };
}
