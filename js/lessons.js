import { ADORNOS, PATTERNS, STEPS, eventsAt } from './patterns.js';
import { judgeOnes, nearest, tolerance } from './judge.js';
import { CORO, SONGS, VERSO, songEvents } from './songs.js';

const TAPS = 6;
const pick = (list) => list[Math.floor(Math.random() * list.length)];

// ---- Material para los ejercicios de oído ----
const strokes = (sound, n = 3) => Array.from({ length: n }, (_, i) => ({ sound, gain: 1, channel: 'campana', at: i * 0.45 }));
const loop = (channels, options = {}, bpm = 120) => {
  const out = [];
  for (let step = 0; step < STEPS; step++) {
    for (const e of eventsAt(0, step, channels, { nivel: 'completa', ...options })) out.push({ ...e, at: (step * 30) / bpm });
  }
  return out;
};
const music = (bell) => {
  const section = { channels: [...CORO, ...(bell ? ['campana'] : [])], piano: true };
  return Array.from({ length: STEPS }, (_, step) => songEvents(SONGS[1], 0, step, section, { nivel: 'completa' })
    .map((e) => ({ ...e, at: (step * 30) / 110 }))).flat();
};

const song = SONGS[0];
const soft = { channels: ['congas', 'bajo', 'cascara'], piano: true };

export const PASS = 70; // nota mínima para aprobar, sobre 100

export const MODULES = [
  { name: 'Educa el oído', ids: ['voces', 'quien', 'hay'] },
  { name: 'Suelta la mano', ids: ['pulso', 'repite', 'cuenta'] },
  { name: 'Siente el 1', ids: ['uno', 'largas', 'completa'] },
  { name: 'Entra en el coro', ids: ['coro', 'reto', 'vecina'] },
  { name: 'Listo para la rumba', ids: ['clave', 'rapido', 'esquina'] },
  { name: 'Adorna tu toque', ids: ['mezcla', 'llamado', 'remate', 'corrido', 'conclave', 'libre'], about: 'adornos' },
];

// La nota del módulo es el promedio; lo que no se ha hecho cuenta como cero.
export function moduleGrade(module, scores) {
  const done = module.ids.filter((id) => scores[id] !== undefined);
  const grade = Math.round(module.ids.reduce((sum, id) => sum + (scores[id] ?? 0), 0) / module.ids.length);
  const weakest = module.ids.reduce((a, b) => ((scores[b] ?? -1) < (scores[a] ?? -1) ? b : a));
  return { grade, done: done.length, complete: done.length === module.ids.length, passed: done.length === module.ids.length && grade >= PASS, weakest };
}

// Primer módulo anterior que falta aprobar, o null si está listo para entrar al módulo `index`.
export function pendingBefore(index, scores) {
  const i = MODULES.slice(0, index).findIndex((m) => !moduleGrade(m, scores).passed);
  return i < 0 ? null : i;
}

const songPiece = (tune, nivel) => ({
  nivel,
  sections: [
    { name: 'Verso', cycles: 4, channels: VERSO, piano: true, melody: 'verso' },
    { name: 'Coro', cycles: 4, channels: CORO, piano: true, melody: 'coro', play: true },
  ],
  source: (c, s, section) => songEvents(tune, c, s, section, {}),
});

// Tres vueltas normales y una adornada. fill: la vuelta adornada, o null si la inventa la persona.
const adorno = (fill, source = (c, s) => eventsAt(c, s, ['pulso', 'congas'])) => ({
  nivel: 'completa', fill,
  lap: (i) => (i % 4 === 3 ? fill : PATTERNS.campana.completa['2-3']),
  sections: [
    { name: 'Escucha', cycles: 4, bell: true },
    { name: 'Cuenta', cycles: 1 },
    { name: 'Tu turno', cycles: 8, play: true },
  ].filter((s) => fill || !s.bell),
  source,
});
const chorus = { channels: CORO, piano: true, melody: 'coro' };
const withSong = (tune) => (c, s) => songEvents(tune, c, s, chorus, {});

export const LESSONS = {
  voces: {
    type: 'quiz', title: '¿Boca o abajo?',
    text: 'Tu campana tiene dos sonidos. Toca cada tarjeta y óyela varias veces. Cuando los distingas, empieza.',
    question: '¿Qué parte de la campana suena?',
    options: [
      { id: 'boca', name: 'Boca', hint: 'Grave y larga: «taaan»', events: () => strokes('boca') },
      { id: 'cuerpo', name: 'Abajo', hint: 'En el cuerpo: aguda y corta, «ti»', events: () => strokes('cuerpo') },
    ],
  },
  quien: {
    type: 'quiz', title: '¿Quién suena?',
    text: 'Conoce a los músicos uno por uno. Toca cada tarjeta y luego adivina cuál suena.',
    question: '¿Qué instrumento suena?',
    options: [
      { id: 'campana', name: 'Campana', hint: 'Metálica: boca y dos abajo', events: () => loop(['campana']) },
      { id: 'clave', name: 'Clave', hint: 'Dos palitos: 5 golpes secos', events: () => loop(['clave'], { clave: '2-3' }) },
      { id: 'congas', name: 'Congas', hint: 'Tambor: busca el «pum-pum»', events: () => loop(['congas']) },
      { id: 'bajo', name: 'Bajo', hint: 'Notas muy graves', events: () => loop(['bajo']) },
    ],
  },
  hay: {
    type: 'quiz', title: '¿Hay campana?',
    text: 'Ahora suenan todos juntos. En unas partes hay campana y en otras no. Oye las dos y luego decide.',
    question: '¿Suena la campana?',
    options: [
      { id: 'si', name: 'Con campana', hint: 'Así suena el coro', events: () => music(true) },
      { id: 'no', name: 'Sin campana', hint: 'Más suave, como el verso', events: () => music(false) },
    ],
  },
  repite: {
    type: 'echo', title: 'Repite conmigo',
    text: 'La app toca unos golpes y tú los repites en la campana. No importa la velocidad, solo el orden.',
    phrases: ['BB', 'cc', 'Bc', 'BcB', 'Bcc', 'BccB'],
  },
  pulso: {
    type: 'pulse', title: 'Lleva el paso', bpm: 70,
    text: 'Marca con el pie, como si caminaras. Toca la campana con cada clic: 1, 2, 3, 4…',
    count: 16,
  },
  cuenta: {
    type: 'perform', title: 'Cuenta 8 y toca', bpm: 70,
    text: 'Oyes una vuelta contando hasta 8. En la siguiente tocas tú, solo en la boca: 1, 3, 5 y 7.',
    piece: {
      nivel: 'boca',
      sections: [{ name: 'Cuenta', cycles: 1 }, { name: 'Tu turno', cycles: 4, play: true }],
      source: (c, s, section) => eventsAt(c, s, section.play ? ['congas', 'pulso'] : ['pulso', 'congas']),
    },
  },
  uno: {
    type: 'one', title: 'Halla el 1, con ayuda', bpm: 80, help: true,
    text: 'El 1 es donde vuelve a empezar todo. Primero míralo pasar dos vueltas. Después la cuenta se esconde y tú tocas en cada 1.',
  },
  coro: {
    type: 'perform', title: 'Entra en el coro', bpm: 80,
    text: 'En el verso solo escuchas. Cuatro clics te avisan y entras en el 1 del coro, solo con la boca: 1, 3, 5 y 7.',
    piece: songPiece(SONGS[0], 'boca'),
  },
  completa: {
    type: 'perform', title: 'El patrón actual', bpm: 60,
    text: 'Empieza en el 1: boca, una abajo, boca. Luego la vuelta: dos abajo y boca, dos abajo y boca, dos abajo y boca, una abajo y boca. Repítela sin parar.',
    piece: {
      nivel: 'completa',
      sections: [{ name: 'Cuenta', cycles: 1 }, { name: 'Tu turno', cycles: 4, play: true }],
      source: (c, s) => eventsAt(c, s, ['pulso', 'congas']),
    },
  },
  largas: {
    type: 'echo', title: 'Arma el patrón por partes',
    text: 'Primero cómo se empieza: boca, una abajo, boca. Después la vuelta: tres veces «dos abajo y boca» y una vez «una abajo y boca». Escucha y repite.',
    phrases: ['BcB', 'ccB', 'ccBccBccB', 'cB', 'BcBccBccBccBcB'],
  },
  vecina: {
    type: 'perform', title: 'Coro con el patrón actual', bpm: 95,
    text: 'Una canción más rápida. Escucha el verso y entra en el 1 del coro con: boca, una abajo, boca. De ahí sigue la vuelta.',
    piece: songPiece(SONGS[1], 'completa'),
  },
  clave: {
    type: 'quiz', title: '¿Clave 2-3 o 3-2?',
    text: 'El clic agudo marca el 1. Si después del 1 oyes dos golpes y luego tres, es 2-3. Si oyes tres y luego dos, es 3-2.',
    question: '¿Qué clave suena?',
    options: [
      { id: '2-3', name: '2-3', hint: 'Primero dos golpes, luego tres', events: () => loop(['clave', 'pulso'], { clave: '2-3' }) },
      { id: '3-2', name: '3-2', hint: 'Primero tres golpes, luego dos', events: () => loop(['clave', 'pulso'], { clave: '3-2' }) },
    ],
  },
  rapido: {
    type: 'one', title: 'Halla el 1 a velocidad de baile', bpm: 150,
    text: 'Sin cuenta y casi a la velocidad de una salsa de verdad. Escucha y toca en cada 1.',
  },
  esquina: {
    type: 'perform', title: 'El examen: Esquina caliente', bpm: 130,
    text: 'Una canción movida, con el patrón actual. Si entras en el 1 y te sostienes, ya puedes tocar con otros.',
    piece: songPiece(SONGS[2], 'completa'),
  },
  mezcla: {
    type: 'perform', title: 'Cambia la vuelta', bpm: 70,
    text: 'El adorno más fácil: tres vueltas normales y una a la forma antigua, con «dos abajo» en todo. Solo cambia un golpe.',
    piece: adorno(ADORNOS.mezcla),
  },
  llamado: {
    type: 'perform', title: 'El llamado: cuatro bocas', bpm: 70,
    text: 'En la segunda mitad de la vuelta tocas solo boca: 5, 6, 7 y 8. Sirve para avisar que viene otra parte de la canción.',
    piece: adorno(ADORNOS.llamado),
  },
  remate: {
    type: 'perform', title: 'El remate: boca, boca', bpm: 70,
    text: 'Los dos últimos «abajo» se vuelven dos bocas seguidas, en el 8 y su «y». Te empujan de vuelta al 1.',
    piece: adorno(ADORNOS.remate),
  },
  corrido: {
    type: 'perform', title: 'El corrido: tres abajo', bpm: 70,
    text: 'Al final de la vuelta metes un «abajo» de más: boca y tres abajo seguidos. Tócalos suaves, sin apurarte.',
    piece: adorno(ADORNOS.corrido),
  },
  conclave: {
    type: 'perform', title: 'Bocas con la clave', bpm: 60,
    text: 'El más difícil: en la segunda mitad las bocas caen con la clave 2-3, en el 5, la «y» del 6 y el 8. En medio va un abajo: boca, abajo, boca, abajo, boca.',
    piece: adorno(ADORNOS.conclave, (c, s) => eventsAt(c, s, ['pulso', 'congas', 'clave'], { clave: '2-3' })),
  },
  libre: {
    type: 'perform', title: 'Inventa el tuyo', bpm: 75,
    text: 'Tocas tres vueltas normales y en la cuarta adornas como quieras. La app no califica lo que inventes, solo que mantengas la vuelta y que caigas otra vez en el 1.',
    piece: adorno(null, withSong(SONGS[0])),
  },
  reto: {
    type: 'one', title: 'Halla el 1 sin ayuda', bpm: 90,
    text: 'La música arranca en cualquier punto y no hay cuenta. Escucha con calma y toca en cada 1.',
  },
};
export const ORDER = MODULES.flatMap((m) => m.ids);

// Crea la actividad de una lección. ui: { status, showStep, flash, hideCount, choices, finish }
export function createActivity(lesson, { engine, ui }) {
  return { quiz, echo, pulse, one }[lesson.type](lesson, engine, ui);
}

function quiz(lesson, engine, ui) {
  const ROUNDS = 6;
  let round = 0, good = 0, answer = null, previous = [];
  const play = (option) => engine.phrase(option.events());

  function ask() {
    round++;
    // Nunca la misma respuesta tres veces seguidas.
    const [a, b] = previous.slice(-2);
    answer = pick(lesson.options.filter((o) => !(a === o && b === o)));
    previous.push(answer);
    ui.status(`${round} de ${ROUNDS}. ${lesson.question}`);
    ui.choices(lesson.options, { onPick: reply, onReplay: () => play(answer) });
    play(answer);
  }
  function reply(option) {
    const right = option === answer;
    if (right) good++;
    ui.status(right ? `¡Sí! Era: ${answer.name}` : `Era: ${answer.name}. ${answer.hint}`, right);
    ui.choices(lesson.options, {
      reveal: { answer, option }, onReplay: () => play(answer),
      onNext: round < ROUNDS ? ask : () => {
        engine.stop();
        const score = Math.round((good / ROUNDS) * 100);
        ui.finish({
          title: `${good} de ${ROUNDS}`,
          lines: [score >= PASS ? '¡Tu oído ya lo distingue!' : 'Vas bien. Vuelve a oír las tarjetas y repite: el oído se educa repitiendo.'],
          score,
        });
      },
    });
  }
  return {
    intro: () => ui.choices(lesson.options, { onPick: play }),
    start: ask,
  };
}

// Cuándo suena cada golpe de una frase: la boca y el abajo solo duran un tiempo; dos abajo, medio cada uno.
const UNIT = 0.3;
export function phraseTimes(phrase) {
  let at = 0;
  return [...phrase].map((mark, i) => {
    const start = at;
    const pair = mark === 'c' && (phrase[i + 1] === 'c' || phrase[i - 1] === 'c');
    at += pair ? UNIT : UNIT * 2;
    return start;
  });
}

function echo(lesson, engine, ui) {
  let index = 0, heard = [], listening = false, slips = 0, timer;
  const zone = { B: 'boca', c: 'cuerpo' };

  async function present() {
    listening = false;
    heard = [];
    const phrase = [...lesson.phrases[index]];
    const run = (timer = {});
    ui.status(`${index + 1} de ${lesson.phrases.length}. Escucha…`);
    const times = phraseTimes(lesson.phrases[index]);
    await engine.phrase(phrase.map((m, i) => ({ sound: zone[m], gain: 1, channel: 'campana', at: 0.3 + times[i] })));
    const began = performance.now() + 380;
    for (const [i, m] of phrase.entries()) {
      await new Promise((r) => setTimeout(r, began + times[i] * 1000 - performance.now()));
      if (timer !== run) return;
      ui.flash(zone[m]);
    }
    await new Promise((r) => setTimeout(r, 450));
    if (timer !== run) return;
    heard = [];
    listening = true;
    ui.status('Ahora tú', true);
  }
  return {
    start: present,
    stop() { timer = null; listening = false; },
    hit(z) {
      if (!listening) return;
      const phrase = lesson.phrases[index];
      heard.push(z === 'boca' ? 'B' : 'c');
      const i = heard.length - 1;
      if (heard[i] !== phrase[i]) {
        slips++;
        listening = false;
        ui.status(`Ahí iba ${phrase[i] === 'B' ? 'boca' : 'abajo'}. Oye otra vez`);
        const run = (timer = {});
        setTimeout(() => { if (timer === run) present(); }, 1300);
      } else if (heard.length === phrase.length) {
        listening = false;
        index++;
        if (index === lesson.phrases.length) {
          ui.finish({ title: '¡Las repetiste todas!', lines: [slips ? `Con ${slips} ${slips === 1 ? 'tropiezo' : 'tropiezos'} en el camino, y así se aprende.` : 'Y sin ningún tropiezo.'], score: Math.max(30, 100 - slips * 10) });
          return;
        }
        ui.status('¡Eso!', true);
        const run = (timer = {});
        setTimeout(() => { if (timer === run) present(); }, 1000);
      }
    },
  };
}

function pulse(lesson, engine, ui) {
  const hits = [];
  return {
    start() {
      ui.status(`Toca con cada clic. Faltan ${lesson.count}`);
      return engine.start({
        source: (c, s) => eventsAt(c, s, ['pulso', 'congas']),
        onStep: ({ step }) => ui.showStep(step),
      });
    },
    hit(zone, time) {
      hits.push(time);
      ui.status(`Toca con cada clic. Faltan ${lesson.count - hits.length}`);
      if (hits.length < lesson.count) return;
      const beats = engine.log.filter((s) => s.step % 2 === 0);
      const tol = tolerance(engine.stepDuration) * 1.3;
      // Los cuatro primeros son para acomodarse.
      const scored = hits.slice(4);
      const good = scored.filter((t) => Math.abs(nearest(t, beats).error) <= tol).length;
      const score = Math.round((good / scored.length) * 100);
      const passed = score >= PASS;
      ui.finish({
        title: passed ? '¡Llevas el paso!' : 'Casi',
        lines: [`${good} de ${scored.length} golpes cayeron con el clic.`, ...(passed ? [] : ['Camina en el puesto mientras suena y toca cuando pise el pie.'])],
        score, delayHint: !passed,
      });
    },
  };
}

function one(lesson, engine, ui) {
  const shown = lesson.help ? 2 : 0;
  const hits = [];
  let open = !lesson.help;
  const ask = () => ui.status(`Toca en cada 1. Faltan ${TAPS - hits.length}`, true);
  return {
    start() {
      ui.hideCount(!lesson.help);
      if (open) ask();
      return engine.start({
        startStep: lesson.help ? 0 : Math.floor(Math.random() * STEPS),
        source(c, s) {
          const events = songEvents(song, c, s, soft, {});
          if (c < shown) events.push(...eventsAt(c, s, ['pulso']));
          return events;
        },
        onStep({ cycle, step }) {
          if (cycle < shown) {
            ui.showStep(step);
            ui.status(step < 2 ? '¡Este es el 1!' : `Mira y cuenta: ${Math.floor(step / 2) + 1}`, step < 2);
          } else if (!open) {
            open = true;
            ui.hideCount(true);
            ask();
          }
        },
      });
    },
    hit(zone, time) {
      // Un golpe apenas antes del primer 1 sin cuenta también vale.
      const last = engine.log.findLast((s) => s.time <= time);
      if (!open && !(last && last.cycle === shown - 1 && last.step >= 15)) return;
      hits.push(time);
      if (hits.length < TAPS) return ask();
      const taps = judgeOnes(hits, engine.log, engine.stepDuration);
      const count = (n) => taps.filter((t) => t.beat === n).length;
      const good = taps.filter((t) => t.ok).length;
      const score = Math.round((good / TAPS) * 100);
      const passed = score >= PASS;
      let advice = 'Oye el «pum-pum» de las congas: justo después viene el 1 o el 5. Prueba más lento.';
      if (passed) advice = '¡Ya sientes dónde empieza la vuelta!';
      else if (count(5) > TAPS / 2) advice = 'Vas a la mitad de la vuelta, en el 5. Es el error más común: espera 4 tiempos más.';
      else if (count(1) > TAPS / 2) advice = 'Encontraste el 1, solo falta pegarle justo. Marca con el pie antes de tocar.';
      ui.finish({ title: `${good} de ${TAPS} en el 1`, lines: [advice], taps, score });
      return undefined;
    },
  };
}
