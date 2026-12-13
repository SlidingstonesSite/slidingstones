// Configurazione PUBBLICA del sito. Qui non vanno mai segreti.
export const CONFIG = {
  // URL del Worker Cloudflare (es. "https://pietre-api.TUONOME.workers.dev"). Vuoto = invio utenti disattivato.
  WORKER_URL: 'https://pietre-backend.slidingstones-mail.workers.dev',
  // Chiave PUBBLICA di Cloudflare Turnstile (la "site key"; la chiave segreta sta solo nel Worker).
  TURNSTILE_SITEKEY: '0x4AAAAAAGttulSHESxX1b2J',
  // Formato accettato per l'ID della pietra (deve coincidere con quello del Worker).
  ID_PATTERN: '^(ST|SST|SH|SP)\\d{3,4}$',
  DATA_URL: 'data/stones.json',
  THUMBS_URL: 'data/thumbs.json',    // opzionale: dove sta la pietra in ogni foto (anteprime rotonde)
  TAGS_URL: 'data/tags.json',        // opzionale: prodotto dall'analisi immagini
  VOCAB_URL: 'data/vocab.json',
  MAX_TRAILS: 150,
  PAGE_SIZE: 40,
};
