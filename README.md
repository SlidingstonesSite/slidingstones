# Mappa delle Pietre (slidingstones)

Sito statico (GitHub Pages): mappa delle pietre, filtri, statistiche, storia di ogni pietra.
I dati (`data/stones.json`) sono aggiornati automaticamente dal repo privato `pietre-backend`.

Pubblicazione: Settings → Pages → Deploy from a branch → `main` / root.
Configurazione per l'invio di nuove pietre: `js/config.js` (`WORKER_URL`, `TURNSTILE_SITEKEY`).
Guida completa: vedi `docs/GUIDA-INSTALLAZIONE.md` nel repo `pietre-backend`.

Test: `npm ci && node --test test/core.test.mjs test/imgproc.test.mjs`
