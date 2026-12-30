import { STEPS } from './patterns.js';

// Margen para dar un golpe por bueno: 100 ms, o menos si el tempo es muy rápido.
export const tolerance = (stepDuration) => Math.min(0.1, stepDuration * 0.45);

export function nearest(time, steps) {
  let best = null;
  for (const s of steps) {
    if (!best || Math.abs(s.time - time) < Math.abs(best.time - time)) best = s;
  }
  return best && { ...best, error: time - best.time };
}

// ¿En qué tiempo cayó cada intento de marcar el 1?
export function judgeOnes(hits, steps, stepDuration) {
  return hits.map((time) => {
    const beat = nearest(time, steps.filter((s) => s.step % 2 === 0));
    const ok = beat.step === 0 && Math.abs(beat.error) <= tolerance(stepDuration) * 1.3;
    return { ok, beat: beat.step / 2 + 1, error: beat.error };
  });
}

// Compara golpes con los pasos que tocaba tocar. Cada golpe cuenta para un solo objetivo.
export function judgePattern(hits, targets, stepDuration) {
  const tol = tolerance(stepDuration);
  const free = [...hits];
  let good = 0;
  const errors = [];
  for (const target of targets) {
    let pick = -1;
    free.forEach((h, i) => {
      const d = Math.abs(h.time - target.time);
      if (d <= tol && (pick < 0 || d < Math.abs(free[pick].time - target.time))) pick = i;
    });
    if (pick < 0) continue;
    const [h] = free.splice(pick, 1);
    if (h.zone && target.zone && h.zone !== target.zone) continue;
    good++;
    errors.push(h.time - target.time);
  }
  return { good, total: targets.length, extra: free.length, drift: median(errors) };
}

// La primera entrada: en el 1, cruzada en el 5 o en otro tiempo.
export function judgeEntry(firstHit, steps, entryTime, stepDuration) {
  if (firstHit === undefined) return { kind: 'nada' };
  const tol = tolerance(stepDuration) * 1.3;
  const s = nearest(firstHit, steps);
  if (Math.abs(firstHit - entryTime) <= tol) return { kind: 'bien', error: firstHit - entryTime };
  if (firstHit < entryTime) return { kind: 'antes', step: s.step };
  if (s.step === 0) return { kind: 'tarde', step: 0 };
  if (s.step === STEPS / 2) return { kind: 'cruzado', step: s.step };
  return { kind: 'fuera', step: s.step };
}

export function median(values) {
  if (!values.length) return 0;
  const v = [...values].sort((a, b) => a - b);
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}
