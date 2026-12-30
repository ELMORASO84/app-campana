import { STEPS } from './patterns.js';

const el = (tag, cls, text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });

// Dibuja los 8 tiempos en dos compases. rows: [{ name, marks, off }]
export function createTimeline(box) {
  let columns = [];
  let lit = -1;
  return {
    draw(rows, label, bars = [0, 8]) {
      columns = Array.from({ length: STEPS }, () => []);
      box.replaceChildren(...bars.map((from) => {
        const bar = el('div', 'bar');
        const all = [{ name: '', cls: 'nums' }, ...rows];
        for (const { name, marks, off, cls } of all) {
          const row = el('div', `row ${cls ?? ''} ${off ? 'off' : ''}`);
          row.append(el('b', '', name));
          for (let i = from; i < from + 8; i++) {
            const cell = el('div', i % 2 ? 'cell y' : 'cell');
            if (!marks) cell.textContent = i % 2 ? 'y' : i / 2 + 1;
            else if (marks[i]) cell.append(el('i', `dot ${marks[i]}`));
            columns[i].push(cell);
            row.append(cell);
          }
          bar.append(row);
        }
        return bar;
      }));
      box.setAttribute('aria-label', label);
      lit = -1;
    },
    show(step) {
      if (step === lit) return;
      columns[lit]?.forEach((c) => c.classList.remove('now'));
      columns[step]?.forEach((c) => c.classList.add('now'));
      lit = step;
    },
  };
}

export const bellLabel = (marks) => {
  const beats = (mark) => marks
    .flatMap((m, i) => (m === mark ? [`${Math.floor(i / 2) + 1}${i % 2 ? ' y' : ''}`] : [])).join(', ');
  const body = beats('c');
  return `Campana: boca en ${beats('B')}${body ? `; abajo en ${body}` : ''}`;
};
