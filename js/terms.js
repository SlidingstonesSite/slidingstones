// Termini d'uso e informativa privacy. Il testo valido è quello italiano (nelle altre lingue compare un avviso).
import { h } from './util.js';
import { t, getLang } from './i18n.js';
import { INSTAGRAM, EMAIL } from './home.js';

export const TERMS_DATE = '15 dicembre 2026';

const TERMS = [
  ['1. Chi gestisce il sito', [
    'SlidingStones («il Progetto») è un progetto amatoriale, senza scopo di lucro. Non è un’azienda e non vende nulla.',
    'Per qualsiasi comunicazione, compresi dubbi, segnalazioni e richieste sui tuoi dati, i contatti ufficiali sono l’email slidingstones.mail@gmail.com e il profilo Instagram @slidingstones.']],
  ['2. Il servizio', [
    'Il sito mostra su una mappa il viaggio di pietre dipinte a mano e lasciate in luoghi pubblici. Chi trova una pietra può segnalarne la posizione con una foto. Quando sono disponibili, si possono anche partecipare a sondaggi e creare una propria pietra.',
    'Il servizio è gratuito e offerto «così com’è», senza garanzie di continuità, precisione o assenza di errori.']],
  ['3. Accettazione e aggiornamenti', [
    'Usando il sito accetti questi Termini e l’Informativa privacy qui sotto: alla prima visita ti chiediamo di confermarlo. Se non li accetti, non usare il sito.',
    'Possiamo aggiornare Termini e Informativa. Quando lo facciamo in modo rilevante te lo chiediamo di nuovo all’apertura del sito; la data dell’ultimo aggiornamento è indicata qui sopra.']],
  ['4. Età', [
    'Per inviare foto o creare un account devi avere almeno 14 anni. Sotto questa età serve il consenso di chi esercita la responsabilità genitoriale.']],
  ['5. Account', [
    'Quando gli amministratori li attivano, puoi creare un account accedendo con Google. È facoltativo: la mappa e l’invio delle foto funzionano anche senza. Alcune sezioni possono essere riservate a chi ha un account.',
    'Sei responsabile di ciò che avviene con il tuo account e delle informazioni che inserisci, che devono essere veritiere e non appartenere ad altri. Puoi chiedere in ogni momento l’eliminazione dell’account (vedi punto 11).',
    'Tutto ciò che appare sul sito è anonimo: email, nome e gli altri dati del tuo account non vengono mai mostrati. Il tuo nome utente può comparire accanto a una pietra solo se dai il consenso e gli amministratori decidono di mostrarlo per quella pietra.',
    'Quando gli amministratori attivano «Crea la tua pietra», con l’account puoi prenotare un codice: resta tuo per il periodo indicato, poi scade se non chiedi la pubblicazione. Un codice prenotato, annullato o scaduto non viene mai assegnato a nessun altro. La pubblicazione della pietra avviene solo dopo l’approvazione degli amministratori. L’anteprima «prova come verrà» funziona solo sul tuo dispositivo: la foto non viene inviata.']],
  ['6. Contenuti che invii', [
    'Foto, testi, disegni e informazioni che invii restano tuoi. Inviandoli dichiari di averne i diritti e ci concedi gratuitamente il permesso, non esclusivo e valido in tutto il mondo, di pubblicarli sul sito e sui canali del Progetto finché restano pubblicati.',
    'È vietato inviare: volti o dati personali riconoscibili di altre persone senza il loro consenso; targhe, indirizzi privati o informazioni che permettano di rintracciare qualcuno; contenuti offensivi, violenti, sessuali, discriminatori, illegali o che violano diritti altrui; pubblicità, spam, link o codice informatico; tentativi di aggirare i controlli, alterare i voti o sovraccaricare il servizio.']],
  ['7. Moderazione', [
    'Ogni invio viene controllato prima della pubblicazione. Possiamo rifiutare, modificare (ad esempio coprendo volti o ritagliando la foto) o rimuovere qualsiasi contenuto, e bloccare chi viola questi Termini, anche senza preavviso.']],
  ['8. Le pietre nel mondo reale', [
    'Chi lascia una pietra lo fa sotto la propria responsabilità e deve rispettare leggi, regolamenti locali, proprietà private, aree protette, beni culturali e ambiente.',
    'Non lasciare pietre dove possano essere pericolose (strade, sentieri, scale, luoghi dove si cammina o si guida) e non usare materiali dannosi. Il Progetto non organizza né controlla dove vengono lasciate o trovate le pietre e non risponde di danni legati alla loro presenza, al loro ritrovamento o al loro spostamento.']],
  ['9. Codici delle pietre', [
    'I codici sono assegnati dal Progetto e non vengono mai riutilizzati, nemmeno dopo un’eliminazione, così da evitare pietre diverse con lo stesso codice. Un codice non dà alcun diritto di proprietà sul codice stesso o sulla pietra.',
    'Una prenotazione di codice non usata può essere annullata dopo il tempo indicato al momento della prenotazione; il codice resta comunque inutilizzabile per chiunque altro.']],
  ['10. Sondaggi (quando disponibili)', [
    'I sondaggi sono solo per gioco: non prevedono premi né vantaggi economici. Possiamo annullare voti irregolari, chiudere o rimuovere un sondaggio e decidere se e come mostrarne i risultati.']],
  ['11. Eliminazione', [
    'Puoi chiedere la rimozione di una tua foto o del tuo account (dalla schermata Account). Dopo l’approvazione degli amministratori l’account viene subito disattivato; i suoi dati vengono conservati 7 giorni (per correggere errori o fermare abusi) e poi cancellati definitivamente.',
    'Le pietre già pubblicate e le loro tappe restano sulla mappa in forma anonima, perché il loro viaggio appartiene anche a chi le ha trovate. Quando l’opzione è disponibile puoi chiedere anche la rimozione delle pietre che hai creato: gli amministratori valutano la richiesta e possono rimuovere in tutto o in parte pietre e tappe, ma la rimozione non è garantita.',
    'I voti dati nei sondaggi restano conteggiati in forma anonima. Di un codice resta solo l’informazione che è già stato usato, senza dati personali, perché non venga mai riassegnato.']],
  ['12. Responsabilità', [
    'Posizioni, località, distanze, statistiche e riconoscimenti automatici delle foto sono indicativi e possono contenere errori.',
    'Nei limiti consentiti dalla legge, il Progetto e chi lo gestisce non sono responsabili per danni diretti o indiretti derivanti dall’uso del sito, dai contenuti inviati dagli utenti, dalle pietre o da servizi di terzi. Restano salvi i diritti che la legge riconosce ai consumatori e le responsabilità che la legge non permette di escludere.']],
  ['13. Servizi di terzi', [
    'Il sito usa servizi esterni, ognuno con i propri termini: GitHub (ospita il sito), Cloudflare (riceve gli invii, gestisce gli account e protegge dai robot con Turnstile), Google (accesso agli account), OpenStreetMap (mappe), GeoNames (nomi delle località), Telegram (strumenti degli amministratori e, se le attivi, notifiche per gli utenti), Instagram (contatti) e i siti che ospitano alcune foto.']],
  ['14. Modifiche', [
    'Possiamo modificare questi Termini o il sito in qualsiasi momento. Le modifiche importanti vengono segnalate sul sito; continuare a usarlo significa accettarle.']],
  ['15. Legge applicabile', [
    'Si applica la legge italiana. Per i consumatori è competente il tribunale del luogo di residenza del consumatore.']],
];

const PRIVACY = [
  ['Chi tratta i dati', ['Il Progetto SlidingStones, contattabile all’email slidingstones.mail@gmail.com o su Instagram @slidingstones.']],
  ['Quali dati', [
    'Se invii una pietra: la foto, il codice, la posizione e la data che indichi, l’eventuale nota.',
    'Per la sicurezza: un codice ricavato dal tuo indirizzo di rete in modo non reversibile, usato solo per limitare gli abusi; la verifica anti-robot di Cloudflare Turnstile.',
    'Riconoscimento della pietra: il confronto della foto avviene sul tuo dispositivo. Se gli amministratori lo attivano, al nostro server viene inviata solo un’impronta numerica della foto (non la foto, né i suoi dati) per proporre anche pietre già rilasciate ma non ancora sulla mappa; l’impronta non viene conservata.',
    'Statistiche anonime, per migliorare il sito: contiamo quante volte il sito viene aperto e visitato e quante volte viene analizzata la foto di una pietra per riconoscerla (anche quando l’analisi avviene solo sul tuo dispositivo e la foto non viene inviata), distinguendo solo «con account» e «senza account». Non registriamo quali pagine guardi né cosa cerchi. Per contare i visitatori diversi usiamo un codice casuale salvato sul tuo dispositivo (o il tuo account, se hai fatto l’accesso), conservato da noi solo in forma non reversibile e solo per fare i conteggi; i dettagli giornalieri vengono cancellati dopo 400 giorni. Nessun servizio esterno, nessuna profilazione. Se il tuo browser chiede di non essere tracciato (Global Privacy Control o Do Not Track) non contiamo nulla.',
    'Sul tuo dispositivo restano solo le tue preferenze (lingua, tema, unità, guida già vista), il fatto che hai accettato questi termini (e quale versione) e il codice casuale delle statistiche: non usiamo cookie di profilazione né statistiche di terze parti.',
    'Se crei un account: accedi con Google, ma di Google non conserviamo email, nome né foto; conserviamo solo un codice ricavato in modo non reversibile dal tuo identificativo Google, per riconoscerti agli accessi successivi. Poi solo ciò che scegli di inserire: nome utente, nome e cognome e contatti (quando richiesti dagli amministratori), il consenso a mostrare il nome utente e la data di creazione. Sul tuo dispositivo resta un codice di accesso casuale, valido al massimo 60 giorni, che viene cancellato quando esci.',
    'Se voti in un sondaggio: le tue scelte, senza nome. Per evitare il doppio voto conserviamo solo un codice ricavato in modo non reversibile dal tuo account oppure da un codice casuale salvato sul tuo dispositivo; il codice di rete usato contro gli abusi viene cancellato dopo 30 giorni.',
    'Se segui delle pietre: l’elenco dei codici che segui. Se attivi le notifiche su Telegram: l’identificativo della chat con il nostro bot, usato solo per mandarti gli avvisi (codice della pietra, località e data della nuova tappa, mai la foto). Puoi scollegare il bot in ogni momento dal sito o scrivendo /stop al bot.',
    'Il pulsante «Accedi con Google» viene caricato da Google solo quando apri la schermata Account: in quel momento Google riceve il tuo indirizzo di rete e, se accedi, sa che hai usato il sito, secondo la propria informativa privacy.']],
  ['Perché', [
    'Per mostrare il viaggio delle pietre e gestire il tuo account (esecuzione del servizio che richiedi), per proteggere il sito da abusi (legittimo interesse) e, solo se lo chiedi, per inviarti aggiornamenti (consenso).']],
  ['Cosa diventa pubblico', [
    'Dopo l’approvazione: la foto, il codice, la posizione e la data della tappa. La nota non è mai pubblica: la leggono solo gli amministratori. Le proposte rifiutate non vengono mai mostrate.',
    'Email, nome e gli altri dati dell’account non vengono mai mostrati. Il nome utente compare solo con il tuo consenso e solo sulle pietre per cui gli amministratori lo decidono; i voti sono sempre anonimi.']],
  ['Per quanto tempo', [
    'Le proposte rifiutate o rimosse vengono cancellate dopo 30 giorni; il codice di sicurezza legato all’indirizzo di rete viene cancellato al più tardi dopo 30 giorni; le tappe pubblicate restano finché il Progetto è attivo o finché ne chiedi la rimozione. I dati di un account eliminato vengono cancellati definitivamente 7 giorni dopo l’approvazione della richiesta.']],
  ['A chi arrivano', [
    'Ai fornitori tecnici indicati nei Termini (GitHub, Cloudflare, Google per il foglio dati e per l’accesso agli account, Telegram per gli amministratori e per le notifiche agli utenti che le attivano), solo per far funzionare il servizio. Nessun dato viene venduto.',
    'Aprendo la mappa il tuo browser scarica le immagini della mappa da OpenStreetMap e alcune foto dai siti che le ospitano: questi servizi vedono il tuo indirizzo di rete, come per qualsiasi sito.']],
  ['I tuoi diritti', [
    'Dalla schermata Account puoi correggere i tuoi dati quando vuoi; per limitarne l’uso od opporti basta eliminare l’account. Per sapere quali dati conserviamo o per qualsiasi altra richiesta scrivi a slidingstones.mail@gmail.com o su Instagram @slidingstones. Se pensi che i tuoi dati siano trattati in modo scorretto puoi rivolgerti al Garante per la protezione dei dati personali.']],
];

export function renderTerms(root) {
  const sec = ([title, ps]) => h('section', {}, h('h3', {}, title), ...ps.map((p) => h('p', {}, p)));
  root.replaceChildren(h('article', { class: 'terms', lang: 'it' },
    getLang() !== 'it' ? h('p', { class: 'terms-note', lang: getLang() }, t('terms.only_it')) : null,
    h('h1', {}, 'Termini d’uso e privacy'),
    h('p', { class: 'hint' }, `Ultimo aggiornamento: ${TERMS_DATE}`),
    h('h2', {}, 'Termini d’uso'),
    ...TERMS.map(sec),
    h('h2', {}, 'Informativa privacy'),
    ...PRIVACY.map(sec),
    h('p', { class: 'terms-contacts' }, h('a', { class: 'btn', href: 'mailto:' + EMAIL }, '✉️ ', EMAIL), ' ', h('a', { class: 'btn', href: INSTAGRAM, target: '_blank', rel: 'noopener noreferrer' }, '📷 @slidingstones'))));
  root.scrollTop = 0;
}
