import { analyze, findDelay } from './listen.js';
import { createLiveEar } from './live-ear.js';

let ear;
onmessage = ({ data: { id, signal, raw, rate, start, times, live, own, first, genre } }) => {
  if (first) ear = createLiveEar(genre);
  postMessage({ id, result: live ? ear.push(live, own) : signal ? analyze(signal) : findDelay(raw, rate, start, times) });
};
