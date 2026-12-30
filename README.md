# Campana

App para aprender a tocar campana de salsa desde cero: clave 2-3 y 3-2, golpes de boca y cuerpo, y cómo entrar en las canciones sin cruzarse. Se instala desde el navegador y funciona sin internet.

**Abrir la app:** https://elmoraso84.github.io/app-campana/

## Publicar una versión nueva

1. Haz los cambios.
2. `node tools/version.mjs 1.1.0 "Qué cambió"` actualiza la versión en `js/version.js`, `service-worker.js` y `version.json`.
3. `npm test`
4. Sube los cambios a `main`. GitHub Pages publica solo, y a quien ya tiene la app le aparece «Actualizar ahora».

Si agregas un archivo a la app, inclúyelo en la lista `FILES` de `service-worker.js`.

## Cómo está hecha

HTML, CSS y JavaScript sin dependencias ni compilación.

| Archivo | Qué hace |
| --- | --- |
| `js/patterns.js` | Los patrones de cada instrumento, en 16 corcheas |
| `js/synth.js` | Calcula el sonido de cada instrumento |
| `js/engine.js` | Reloj, mezcla y compensación del retraso del audio |
| `js/judge.js` | Decide si un golpe cayó a tiempo |
| `js/exercises.js` | Los tres ejercicios de entrada |
| `js/updates.js` | Consulta `version.json` y aplica actualizaciones |

Para probarla en el computador: `npm start` y abre http://localhost:8080

Las fuentes Bowlby One y Figtree usan la licencia SIL Open Font License (ver `fonts/`).
