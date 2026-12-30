import { STEPS } from './patterns.js';
import { BASE_NOTE, SOUND_NAMES, renderSound } from './synth.js';

const LOOKAHEAD = 0.16; // segundos programados por adelantado
const TICK = 25; // ms entre revisiones

const LEVELS = { clave: 0.6, campana: 0.75, congas: 0.6, cascara: 0.32, bongo: 0.4, bajo: 0.75, pulso: 0.35, piano: 0.24, melodia: 0.3, voz: 0.95 };

const HITS = 0.85;

// Voz grabada. La vocal, que es lo que se siente como el golpe, llega a los 0,12 s del archivo.
const VOICES = ['uno', 'cinco'];
const VOICE_LEAD = 0.12;
export const voiceAt = (step) => (step % 8 === 0 ? [{ sound: VOICES[step / 8], channel: 'voz', gain: 1 }] : []);

// Reloj y mezcla. Quien lo usa entrega `source(cycle, step)` con los eventos de cada corchea.
export class Engine {
  bpm = 100;
  playing = false;
  offset = 0; // ajuste de retraso medido por el usuario, en segundos
  log = []; // pasos programados: { cycle, step, time }

  output; // lo que la app saca al parlante
  #ctx; #voices; #buffers = {}; #channels = {}; #hits; #timer; #next; #cycle; #step; #source; #onStep; #seen; #frame; #live = new Set();

  async unlock() {
    if (!this.#ctx) {
      // En iPhone permite que suene aunque el interruptor de silencio esté activo.
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
      const ctx = (this.#ctx = new AudioContext({ latencyHint: 'interactive' }));
      const out = ctx.createDynamicsCompressor();
      out.threshold.value = -10;
      out.ratio.value = 6;
      out.attack.value = 0.002;
      out.release.value = 0.1;
      const master = ctx.createGain();
      master.gain.value = 0.65; // el compresor de Chrome sube el nivel; esto evita que sature
      // Con la campana al doble la suma puede pasarse: los picos se redondean en vez de reventar.
      const curve = Float32Array.from({ length: 4097 }, (_, i) => {
        const x = (i / 4096) * 4 - 2, a = Math.abs(x);
        return Math.sign(x) * (a < 0.8 ? a : 0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18));
      });
      const pre = new GainNode(ctx, { gain: 0.5 }); // la curva cubre de −2 a 2
      const soft = new WaveShaperNode(ctx, { curve });
      out.connect(master).connect(pre).connect(soft).connect(ctx.destination);
      this.output = soft;
      for (const [name, level] of Object.entries(LEVELS)) {
        const trim = ctx.createGain();
        trim.gain.value = level;
        const mix = ctx.createGain();
        mix.gain.value = this.mix?.[name] ?? 1;
        mix.connect(trim).connect(out);
        this.#channels[name] = mix;
      }
      this.#hits = ctx.createGain();
      this.#hits.gain.value = HITS * (this.mix?.toque ?? 1);
      this.#hits.connect(out);
      for (const name of SOUND_NAMES) {
        const data = renderSound(name, ctx.sampleRate);
        const buffer = ctx.createBuffer(1, data.length, ctx.sampleRate);
        buffer.copyToChannel(data, 0);
        this.#buffers[name] = buffer;
      }
      this.#voices = Promise.race([
        new Promise((done) => setTimeout(done, 600)), // no hacer esperar si la red está lenta
        Promise.all(VOICES.map(async (name) => {
          const data = await (await fetch(new URL(`../audio/${name}.wav`, import.meta.url))).arrayBuffer();
          this.#buffers[name] = await ctx.decodeAudioData(data);
        })).catch((error) => console.error(error)),
      ]);
    }
    if (this.#ctx.state !== 'running') await this.#ctx.resume();
  }

  // toque: lo que suena al tocar la campana de la pantalla.
  setMix(mix) {
    this.mix = mix;
    if (!this.#ctx) return;
    for (const [name, node] of Object.entries(this.#channels)) {
      node.gain.setTargetAtTime(mix[name] ?? 1, this.#ctx.currentTime, 0.008);
    }
    this.#hits.gain.setTargetAtTime(HITS * (mix.toque ?? 1), this.#ctx.currentTime, 0.008);
  }

  #play(sound, gain, time, target, note) {
    if (!this.#buffers[sound]) return; // la voz todavía no carga
    const src = this.#ctx.createBufferSource();
    src.buffer = this.#buffers[sound];
    if (note !== undefined) src.playbackRate.value = 2 ** ((note - BASE_NOTE[sound]) / 12);
    const amp = this.#ctx.createGain();
    amp.gain.value = gain;
    src.connect(amp).connect(target);
    if (VOICES.includes(sound)) {
      const begin = time - VOICE_LEAD;
      src.start(Math.max(begin, this.now), Math.max(0, this.now - begin));
    } else src.start(time);
    this.#live.add(src);
    src.onended = () => this.#live.delete(src);
  }

  // Golpe del usuario: suena ya mismo.
  hit(sound) {
    this.#play(sound, 1, 0, this.#hits);
  }

  // Suena un evento en un instante futuro del reloj de audio.
  playAt({ sound, gain, channel, note }, time) {
    this.#play(sound, gain, time, this.#channels[channel], note);
  }

  get voicesReady() {
    return this.#voices;
  }

  get ctx() {
    return this.#ctx;
  }

  get now() {
    return this.#ctx?.currentTime ?? 0;
  }

  // Frase suelta: [{ at: segundos desde ya, ...evento }]. Devuelve cuánto dura.
  async phrase(events) {
    this.stop();
    const turn = (this.turn = {});
    await this.unlock();
    if (this.turn !== turn) return 0;
    const start = this.now + 0.08;
    for (const e of events) this.playAt(e, start + e.at);
    return Math.max(...events.map((e) => e.at)) + 0.5;
  }

  silence() {
    for (const src of this.#live) src.stop();
    this.#live.clear();
  }

  // Momento de la música que el usuario estaba oyendo cuando ocurrió el evento táctil.
  heardAt(event) {
    const age = event ? Math.max(0, (performance.now() - event.timeStamp) / 1000) : 0;
    return this.#ctx.currentTime - age - this.latency - this.offset;
  }

  get latency() {
    return this.#ctx?.outputLatency || this.#ctx?.baseLatency || 0;
  }

  get stepDuration() {
    return 60 / this.bpm / 2;
  }

  async start({ source, onStep, startStep = 0 }) {
    this.stop();
    const turn = (this.turn = {});
    await this.unlock();
    await this.#voices;
    if (this.turn !== turn) return; // se detuvo o reinició mientras el audio despertaba
    this.#source = source;
    this.#onStep = onStep;
    this.#cycle = 0;
    this.#step = startStep;
    this.#next = this.#ctx.currentTime + 0.12;
    this.#seen = 0;
    this.log = [];
    this.playing = true;
    this.#timer = setInterval(() => this.#schedule(), TICK);
    this.#schedule();
    this.#frame = requestAnimationFrame(this.#draw);
  }

  stop() {
    this.turn = null;
    this.playing = false;
    clearInterval(this.#timer);
    cancelAnimationFrame(this.#frame);
    this.silence();
  }

  #schedule() {
    const now = this.#ctx.currentTime;
    // Si el teléfono congeló la app un momento, se retoma sin disparar golpes atrasados.
    if (this.#next < now) this.#next = now + 0.05;
    while (this.playing && this.#next < now + LOOKAHEAD) {
      for (const e of this.#source(this.#cycle, this.#step)) {
        this.#play(e.sound, e.gain, this.#next, this.#channels[e.channel], e.note);
      }
      this.log.push({ cycle: this.#cycle, step: this.#step, time: this.#next });
      this.#next += this.stepDuration;
      if (++this.#step === STEPS) {
        this.#step = 0;
        this.#cycle++;
      }
    }
  }

  // Avisa cada paso cuando realmente se oye, no cuando se programa.
  #draw = () => {
    if (!this.playing) return;
    const heard = this.#ctx.currentTime - this.latency;
    let last;
    while (this.#seen < this.log.length && this.log[this.#seen].time <= heard) last = this.log[this.#seen++];
    if (last) this.#onStep?.(last);
    if (this.log.length > 2000) {
      this.log.splice(0, 1000);
      this.#seen -= 1000;
    }
    this.#frame = requestAnimationFrame(this.#draw);
  };
}
