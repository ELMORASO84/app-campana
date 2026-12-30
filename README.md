# Campana

App para aprender a tocar campana de salsa desde cero: seis módulos con nota (oído, mano, el 1, el coro, velocidad de baile y adornos), canciones originales para tocar encima y campana sobre canciones del celular o de YouTube, que la app escucha para encontrar el ritmo y el 1. Se instala desde el navegador y funciona sin internet.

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
| `js/lessons.js` | Módulos, lecciones y notas |
| `js/songs.js` | Canciones originales |
| `js/perform.js` | Tocar una pieza por secciones y calificarla |
| `js/grid.js` | Tiempos de una grabación a partir de los toques |
| `js/video.js` | La canción de la persona (archivo o YouTube) con la campana encima |
| `js/listen.js` | Encuentra la velocidad, el 1 y el lado de la clave en un sonido |
| `js/listen-worker.js` | Corre `listen.js` sin trabar la pantalla |
| `js/ear.js`, `js/recorder.js` | Lee un archivo o el micrófono y mide el retraso del celular |
| `js/live.js` | Pantalla del modo escucha: toca encima de la música que suena afuera |
| `js/live-ear.js`, `js/follow.js` | Oyen los últimos segundos y mantienen el 1, corrigiéndolo sin brincar |
| `js/echo.js` | Resta del micrófono lo que suena la propia app |
| `js/files.js` | Guarda las canciones del celular dentro de la app |
| `js/phrase.js` | Dibujo del patrón: entrada y vuelta |
| `js/adorno.js` | Letrero del adorno que viene en una canción |
| `js/tabs.js` | Pestañas de opciones |
| `js/timeline.js` | Dibujo de los 8 tiempos |
| `js/judge.js` | Decide si un golpe cayó a tiempo |
| `js/updates.js` | Consulta `version.json` y aplica actualizaciones |

Para probarla en el computador: `npm start` y abre http://localhost:8080

Las fuentes Bowlby One y Figtree usan la licencia SIL Open Font License (ver `fonts/`).

## Cómo escucha

- Un archivo del celular se analiza directo. El navegador no entrega el sonido de un video de YouTube, así que se oye una vez por el micrófono, con parlante. Nada sale del celular.
- `test/listen.test.mjs` mide los aciertos con canciones hechas por la app. No se ha medido con grabaciones comerciales: ahí puede fallar más, sobre todo el lado de la clave.

La voz de `audio/` se generó con SVOX Pico (español), y se recortó para que la vocal caiga a los 0,12 s.
