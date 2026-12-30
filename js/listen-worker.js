import { analyze } from './listen.js';
import { createLiveEar, createSongEar } from './live-ear.js';

let ear;
onmessage = ({ data: { id, signal, live, own, first, genre, whole } }) => {
  if (first) ear = genre ? createLiveEar(genre) : createSongEar();
  postMessage({ id, result: live ? ear.push(live, own, whole) : analyze(signal) });
};
