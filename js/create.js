// Schermata «Crea la tua pietra» (la mostrano o nascondono gli admin).
// A) dipingi e scrivici · B) valutiamola insieme · C) prova: fronte caricato + retro generato con le scritte e il codice.
// Con l'account si prenota un codice (sempre il primo mai usato del gruppo scelto dagli admin) e poi si chiede la pubblicazione.
import { h, toast } from './util.js';
import { t, getLang } from './i18n.js';
import * as A from './auth.js';
import { followPrompt } from './follows.js';

const IG = 'https://www.instagram.com/slidingstones/';
const BACK = ['POST ON INSTAGRAM', 'SLIDINGSTONES', '& MAKE ME TRAVEL'];
const fmtDay = (s) => (s ? new Date(s * 1000).toLocaleDateString(getLang(), { day: 'numeric', month: 'long', year: 'numeric' }) : '');
const errText = (e) => { const k = 'cr.err.' + e; return t(k) === k ? t('cr.err.generic') : t(k); };

let front = null;           // ImageBitmap del fronte scelto (resta sul dispositivo)
let simCode = '';

/**
 * @param o.cfg        impostazioni pubbliche
 * @param o.go         naviga a una schermata
 * @param o.request    apre l'invio per chiedere la pubblicazione del codice
 */
export function renderCreate(root, o) {
  const c = o.cfg.create, acct = o.cfg.acct?.on && o.cfg.google;
  const wrap = h('article', { class: 'cr' });
  root.replaceChildren(wrap);
  const igBtn = () => h('a', { class: 'btn', href: IG, target: '_blank', rel: 'noopener noreferrer' }, '📷 ', t('cr.ig'));
  const modes = [];
  if (c.a) modes.push(h('section', { class: 'cr-card' }, h('div', { class: 'cr-ico', 'aria-hidden': 'true' }, '🖌️'), h('h2', {}, t('cr.a_t')), h('p', {}, t('cr.a_d')), igBtn()));
  if (c.b) modes.push(h('section', { class: 'cr-card' }, h('div', { class: 'cr-ico', 'aria-hidden': 'true' }, '💬'), h('h2', {}, t('cr.b_t')), h('p', {}, t('cr.b_d')), igBtn()));

  const codesBox = h('section', { class: 'cr-codes' });
  const sim = c.c ? simulator(c) : null;
  wrap.append(
    h('h1', {}, '🎨 ', t('cr.title')),
    h('p', { class: 'cr-intro' }, t('cr.intro')),
    modes.length ? h('div', { class: 'cr-grid' }, ...modes) : null,
    sim?.el ?? null,
    acct ? codesBox : null);
  if (acct) drawCodes();

  async function drawCodes() {
    codesBox.replaceChildren(h('h2', {}, '🔖 ', t('cr.codes')), h('p', { class: 'hint' }, t('cr.reserve_d', { d: c.days })));
    if (!A.isSignedIn()) {
      codesBox.append(h('button', { class: 'btn primary', onclick: () => o.go('account') }, '👤 ', t('cr.signin')));
      return;
    }
    const list = h('ul', { class: 'cr-list' }, h('li', { class: 'hint' }, t('acct.loading')));
    const doReserve = async (btn, group) => {
      btn.disabled = true;
      const j = await A.api('/me/reserve', group ? { group } : {});
      btn.disabled = false;
      if (!j.ok) return toast(errText(j.error));
      toast('✅ ' + t('cr.reserved', { c: j.code }));
      draw(j.items);
      simCode = j.code; sim?.redraw();
      codesBox.append(followPrompt(j.code));
    };
    const reserve = h('button', { class: 'btn primary', onclick: () => doReserve(reserve) }, '＋ ', t('cr.reserve'));
    // eventi in corso che permettono di prenotare un codice del loro gruppo (es. «Pietre di Natale»)
    const day = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    const evBtns = (o.cfg.events ?? []).filter((e) => e.create && e.group && e.start <= day && day <= e.end && e.group !== c.group).map((e) => {
      const b = h('button', { class: 'btn primary', onclick: () => doReserve(b, e.group) }, e.icon || '📅', ' ', t('cr.reserve_ev', { e: e.title }));
      return b;
    });
    codesBox.append(list, h('div', { class: 'cr-acts' }, reserve, ...evBtns), h('p', { class: 'hint' }, t('cr.never')));
    const j = await A.api('/me/codes');
    if (!j.ok) { list.replaceChildren(h('li', { class: 'hint' }, errText(j.error))); return; }
    draw(j.items);

    function draw(items) {
      const act = items.filter((x) => x.status === 'reserved');
      if (!simCode && act[0]) { simCode = act[0].code; sim?.redraw(); }
      list.replaceChildren(...(items.length ? items.map((x) => h('li', { class: 'cr-code st-' + x.status },
        h('b', {}, x.code),
        h('span', { class: 'hint' }, x.status === 'reserved' ? t('cr.st_reserved', { d: fmtDay(x.expires_at) }) : t('cr.st_' + x.status)),
        x.status === 'reserved' ? h('span', { class: 'cr-acts' },
          h('button', { class: 'btn primary', onclick: () => o.request(x.code) }, '📸 ', t('cr.request')),
          sim ? h('button', { class: 'btn', onclick: () => { simCode = x.code; sim.redraw(); sim.el.scrollIntoView({ behavior: 'smooth', block: 'start' }); } }, t('cr.use')) : null,
          h('button', { class: 'btn ghost', onclick: async () => {
            if (!confirm(t('cr.cancel_q', { c: x.code }))) return;
            const r = await A.api('/me/code-cancel', { code: x.code });
            if (r.ok) { if (simCode === x.code) { simCode = ''; sim?.redraw(); } draw(r.items); } else toast(errText(r.error));
          } }, t('cr.cancel'))) : null))
        : [h('li', { class: 'hint' }, t('cr.none'))]));
      const full = act.length + items.filter((x) => x.status === 'requested').length >= c.max;
      reserve.hidden = full; for (const b of evBtns) b.hidden = full;
    }
  }
}

/* ---------- C) pietra simulata: tutto nel browser, nessun invio ---------- */
function simulator(c) {
  const cv = h('canvas', { class: 'cr-canvas', width: 1200, height: 640, role: 'img', 'aria-label': t('cr.c_t') });
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
  file.addEventListener('change', async () => {
    const f = file.files[0]; file.value = ''; if (!f || !/^image\//.test(f.type)) return;
    try { front?.close?.(); front = await createImageBitmap(f); redraw(); } catch { toast(t('cr.err.generic')); }
  });
  const dl = h('button', { class: 'btn', onclick: () => cv.toBlob((b) => {
    if (!b) return;
    const a = h('a', { href: URL.createObjectURL(b), download: `slidingstones-${simCode || 'pietra'}.png` }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }, 'image/png') }, '⬇️ ', t('cr.c_dl'));
  function stone(g, cx, cy, rx, ry, fill) {
    g.save(); g.beginPath(); g.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); g.closePath();
    g.shadowColor = 'rgba(0,0,0,.25)'; g.shadowBlur = 24; g.shadowOffsetY = 10; g.fillStyle = fill; g.fill(); g.restore();
  }
  function redraw() {
    const g = cv.getContext('2d'), W = cv.width, H = cv.height, rx = 250, ry = 215;
    g.clearRect(0, 0, W, H);
    const grad = (x) => { const gr = g.createRadialGradient(x - 80, H / 2 - 90, 40, x, H / 2, 300); gr.addColorStop(0, '#b9b2a6'); gr.addColorStop(1, '#7d766b'); return gr; };
    // fronte
    stone(g, 300, H / 2, rx, ry, grad(300));
    if (front) {
      g.save(); g.beginPath(); g.ellipse(300, H / 2, rx - 6, ry - 6, 0, 0, Math.PI * 2); g.clip();
      const k = Math.max((rx * 2) / front.width, (ry * 2) / front.height);
      g.drawImage(front, 300 - (front.width * k) / 2, H / 2 - (front.height * k) / 2, front.width * k, front.height * k); g.restore();
    } else {
      g.fillStyle = 'rgba(255,255,255,.85)'; g.font = '600 30px system-ui, sans-serif'; g.textAlign = 'center'; g.fillText(t('cr.front'), 300, H / 2 + 10);
    }
    // retro
    stone(g, 900, H / 2, rx, ry, grad(900));
    g.fillStyle = '#fff'; g.textAlign = 'center';
    g.font = '700 30px system-ui, sans-serif'; g.fillText(BACK[0], 900, H / 2 - 95);
    g.font = '800 40px system-ui, sans-serif'; g.fillText(BACK[1], 900, H / 2 - 45);
    g.font = '700 30px system-ui, sans-serif'; g.fillText(BACK[2], 900, H / 2 + 5);
    g.font = '800 76px system-ui, sans-serif'; g.fillText(simCode || `${c.group}???`, 900, H / 2 + 105);
    g.font = '500 22px system-ui, sans-serif'; g.fillStyle = '#555'; g.fillText(t('cr.front'), 300, H - 20); g.fillText(t('cr.back'), 900, H - 20);
  }
  redraw();
  const el = h('section', { class: 'cr-card cr-sim' },
    h('div', { class: 'cr-ico', 'aria-hidden': 'true' }, '🪄'), h('h2', {}, t('cr.c_t')), h('p', {}, t('cr.c_d')),
    cv, h('div', { class: 'cr-acts' }, h('button', { class: 'btn primary', onclick: () => file.click() }, '🖼️ ', t('cr.c_pick')), dl, file),
    h('p', { class: 'hint' }, t('cr.c_private')));
  return { el, redraw };
}
