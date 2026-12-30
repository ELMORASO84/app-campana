// Pasa lo que oye el micrófono a la app, con el instante exacto de cada pedazo.
class Recorder extends AudioWorkletProcessor {
  size = 0;
  buffer = new Float32Array(2048);
  own = new Float32Array(2048);

  process([input, own]) {
    if (!input[0]) return true;
    if (this.size === 0) this.time = currentTime;
    this.buffer.set(input[0], this.size);
    // Segunda entrada: lo que suena la propia app, para poder restarlo.
    if (own?.[0]) this.own.set(own[0], this.size);
    else this.own.fill(0, this.size, this.size + input[0].length);
    this.size += input[0].length;
    if (this.size === this.buffer.length) {
      this.port.postMessage({ time: this.time, data: this.buffer.slice(), own: this.own.slice() });
      this.size = 0;
    }
    return true;
  }
}
registerProcessor('recorder', Recorder);
