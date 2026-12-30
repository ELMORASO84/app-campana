// Publica una versión nueva en los tres archivos que la llevan.
// Uso: node tools/version.mjs 1.1.0 "Qué cambió"
import { readFileSync, writeFileSync } from 'node:fs';

const [version, novedades] = process.argv.slice(2);
if (!/^\d+\.\d+\.\d+$/.test(version ?? '') || !novedades) {
  console.error('Uso: node tools/version.mjs 1.1.0 "Qué cambió"');
  process.exit(1);
}
const root = new URL('../', import.meta.url);
for (const file of ['js/version.js', 'service-worker.js']) {
  const path = new URL(file, root);
  writeFileSync(path, readFileSync(path, 'utf8').replace(/VERSION = '[^']+'/, `VERSION = '${version}'`));
}
const fecha = new Date().toISOString().slice(0, 10);
writeFileSync(new URL('version.json', root), `${JSON.stringify({ version, fecha, novedades }, null, 2)}\n`);
console.log(`Versión ${version} lista. Haz commit y súbela a main.`);
