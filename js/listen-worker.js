import { analyze, findDelay } from './listen.js';

onmessage = ({ data: { id, signal, raw, rate, start, times } }) => {
  postMessage({ id, result: signal ? analyze(signal) : findDelay(raw, rate, start, times) });
};
