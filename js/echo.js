// Quita del micrófono lo que la propia app está sonando por el parlante.
// Se conoce exactamente qué sonó (own); se busca con qué retraso y qué forma llegó, y se resta.
const TAPS = 640; // ~58 ms a 11025 Hz: el sonido directo y los primeros rebotes

const turns = {}; // senos y cosenos ya calculados
function fft(re, im, inverse) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const [cr, ci] = (turns[ang] ??= [Math.cos, Math.sin].map((f) => Float64Array.from({ length: half }, (_, k) => f(ang * k))));
    for (let i = 0; i < n; i += len) for (let k = 0; k < half; k++) {
      const a = i + k, b = a + half;
      const xr = re[b] * cr[k] - im[b] * ci[k], xi = re[b] * ci[k] + im[b] * cr[k];
      re[b] = re[a] - xr; im[b] = im[a] - xi;
      re[a] += xr; im[a] += xi;
    }
  }
}

// Resuelve el filtro que mejor convierte `own` en lo que oyó el micrófono (Levinson).
function solve(r, p) {
  const n = p.length, h = new Float64Array(n), a = new Float64Array(n), tmp = new Float64Array(n);
  a[0] = 1;
  let e = r[0];
  h[0] = p[0] / e;
  for (let m = 1; m < n; m++) {
    let k = 0;
    for (let i = 0; i < m; i++) k += a[i] * r[m - i];
    k = -k / e;
    for (let i = 0; i <= m; i++) tmp[i] = a[i] + k * a[m - i];
    a.set(tmp.subarray(0, m + 1));
    e *= 1 - k * k;
    let q = p[m];
    for (let i = 0; i < m; i++) q -= h[i] * r[m - i];
    q /= e;
    for (let i = 0; i <= m; i++) h[i] += q * a[m - i];
  }
  return h;
}

// Devuelve { signal limpio, delay en muestras | null si no se oye a sí misma }
export function cancelEcho(mic, own, maxDelay) {
  const n = 2 ** Math.ceil(Math.log2(mic.length + maxDelay + TAPS));
  let energy = 0;
  for (const x of own) energy += x * x;
  if (energy < 1e-3) return { signal: mic, delay: null };
  // Las dos señales reales viajan en una sola transformada compleja.
  const re = new Float64Array(n), im = new Float64Array(n);
  re.set(own); im.set(mic);
  fft(re, im);
  const xr = new Float64Array(n), xi = new Float64Array(n), ar = new Float64Array(n), ai = new Float64Array(n);
  const hr = new Float64Array(n), hi = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const j = (n - k) % n;
    const or = (re[k] + re[j]) / 2, oi = (im[k] - im[j]) / 2; // own
    const mr = (im[k] + im[j]) / 2, mi = (re[j] - re[k]) / 2; // mic
    hr[k] = or; hi[k] = oi;
    ar[k] = or * or + oi * oi;
    xr[k] = or * mr + oi * mi; xi[k] = or * mi - oi * mr;
  }
  const flat = ar.map(Math.sqrt), top = flat.reduce((a, b) => Math.max(a, b), 0) * 1e-3;
  // El retraso se busca con el espectro emparejado, para que una nota larga no confunda.
  const pr = xr.map((v, k) => v / (flat[k] + top)), pi = xi.map((v, k) => v / (flat[k] + top));
  fft(pr, pi, true);
  let best = 0, sum = 0;
  for (let d = 0; d < maxDelay; d++) { sum += pr[d] ** 2; if (Math.abs(pr[d]) > Math.abs(pr[best])) best = d; }
  if (Math.abs(pr[best]) < 6 * Math.sqrt(sum / maxDelay)) return { signal: mic, delay: null };
  fft(ar, ai, true);
  fft(xr, xi, true);
  const from = Math.max(0, best - 60);
  const r = ar.slice(0, TAPS).map((v) => v / n);
  r[0] *= 1.001;
  const h = solve(r, xr.slice(from, from + TAPS).map((v) => v / n));
  const fr = new Float64Array(n), fi = new Float64Array(n);
  h.forEach((v, i) => { fr[from + i] = v; });
  fft(fr, fi);
  for (let k = 0; k < n; k++) {
    const a = fr[k] * hr[k] - fi[k] * hi[k];
    fi[k] = fr[k] * hi[k] + fi[k] * hr[k];
    fr[k] = a;
  }
  fft(fr, fi, true);
  return { signal: mic.map((v, i) => v - fr[i] / n), delay: best };
}
