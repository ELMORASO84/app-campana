// Letrero del adorno: cuál viene, sus golpes, y cuándo tocarlo.
import { bellLabel, createTimeline } from './timeline.js';

const PHASES = { luego: 'Próximo adorno:', ya: 'En la próxima vuelta:', ahora: '¡Adorna!' };

export function createAdorno(box) {
  const title = document.createElement('p');
  const bar = Object.assign(document.createElement('div'), { className: 'timeline' });
  box.replaceChildren(title, bar);
  const line = createTimeline(bar);
  let was = '';
  return {
    // next: lo que devuelve nextAdorno, o null para esconderlo
    show(next, step = -1) {
      box.hidden = !next;
      if (!next) { was = ''; return; }
      const { name, marks, half, phase } = next;
      const key = `${name} ${half} ${marks.map((m) => m ?? '.').join('')}`;
      if (was !== key) {
        was = key;
        line.draw([{ name: 'Adorno', marks }], bellLabel(marks), [half]);
      }
      const text = `${PHASES[phase]} ${name}`;
      if (title.textContent !== text) title.textContent = text;
      box.classList.toggle('now', phase === 'ahora');
      box.classList.toggle('soon', phase === 'ya');
      line.show(phase === 'ahora' ? step : -1);
    },
  };
}
