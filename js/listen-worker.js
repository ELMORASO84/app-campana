import { analyze, findDelay } from './listen.js';
import { createLiveEar } from './live-ear.js';

let ear;
onmessage = ({ data: { id, signal, raw, rate, start, times, live, own, first } }) => {
  if (first) ear = createLiveEar();
  postMessage({ id, result: live ? ear.push(live, own) : signal ? analyze(signal) : findDelay(raw, rate, start, times) });
};
