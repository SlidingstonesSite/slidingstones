// Schermata «Account»: accesso con Google, profilo, eliminazione dell'account.
// Tutto ciò che si scrive qui viene ricontrollato dal Worker (lunghezze, caratteri ammessi).
import { h, toast } from './util.js';
import { t, getLang } from './i18n.js';
import * as A from './auth.js';
import { CONFIG } from './config.js';
import { getFollows, setFollow } from './follows.js';
import { ID_OK } from './imgproc.js';

const PLATFORMS = ['instagram', 'telegram', 'email', 'tiktok', 'facebook', 'other'];
const PLAT_LABEL = { instagram: 'Instagram', telegram: 'Telegram', email: 'Email', tiktok: 'TikTok', facebook: 'Facebook' };
const errText = (e) => { const k = 'acct.err.' + e; return t(k) === k ? t('acct.err.generic') : t(k); };
const fmtDay = (s) => (s ? new Date(s * 1000).toLocaleDateString(getLang(), { day: 'numeric', month: 'long', year: 'numeric' }) : '');

/**
 * @param root     la <section id="account">
 * @param o.cfg    impostazioni pubbliche { acct, google }
 * @param o.go     naviga a una schermata
 * @param o.notice testo opzionale (es. «accedi per vedere le statistiche»)
 */
export async function renderAccount(root, o) {
  const a = o.cfg.acct, wrap = h('article', { class: 'acct' });
  root.replaceChildren(wrap);
  if (!a?.on || !o.cfg.google) { wrap.append(h('h1', {}, t('acct.title')), h('p', {}, t('acct.off'))); return; }
  if (!A.isSignedIn()) return signInView(wrap, sessionStorage.getItem('adminlink') ? { ...o, notice: '🛡 Accedi con il tuo account Google per collegarlo al tuo profilo admin.' } : o);
  wrap.append(h('p', { class: 'hint' }, t('acct.loading')));
  const me = A.getMe() ?? await A.loadMe();
  if (!me) { if (!A.isSignedIn()) return renderAccount(root, o); wrap.replaceChildren(h('p', {}, errText('network'))); return; }
  profileView(wrap, me, o);
}

function signInView(wrap, o) {
  const box = h('div', { class: 'acct-gbtn', 'aria-live': 'polite' }, h('p', { class: 'hint' }, t('acct.loading')));
  const msg = h('p', { class: 'acct-msg', role: 'status' });
  wrap.replaceChildren(...[
    h('h1', {}, t('acct.title')),
    o.notice ? h('p', { class: 'terms-note' }, o.notice) : null,
    h('section', { class: 'acct-card acct-signin' },
      h('div', { class: 'acct-signin-ico', 'aria-hidden': 'true' }, '👤'),
      h('p', { class: 'acct-why' }, t('acct.why')),
      box, msg,
      h('p', { class: 'hint' }, t('acct.accept'), ' ', h('a', { href: '#/terms' }, t('nav.terms')), '.')),
    h('ul', { class: 'acct-points' }, h('li', {}, '🕶️ ', t('acct.p_anon')), h('li', {}, '🔐 ', t('acct.p_google')), h('li', {}, '🗑️ ', t('acct.p_delete')))].filter(Boolean));
  A.loadGoogle().then((g) => {
    g.accounts.id.initialize({
      client_id: o.cfg.google, ux_mode: 'popup', auto_select: false, itp_support: true, use_fedcm_for_prompt: true,
      callback: async (resp) => {
        msg.textContent = t('acct.signing');
        const j = await A.signIn(resp?.credential);
        if (!j.ok) { msg.textContent = errText(j.error); return; }
        toast(j.created ? t('acct.welcome') : t('acct.hello'));
        o.onSignedIn?.();
      },
    });
    box.replaceChildren();
    g.accounts.id.renderButton(box, { type: 'standard', theme: document.documentElement.dataset.theme === 'dark' ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', shape: 'pill', locale: getLang() });
  }).catch(() => { box.replaceChildren(h('p', {}, t('acct.gsi_fail'))); });
}

function field(label, input, hint) {
  return h('label', { class: 'acct-field' }, h('span', { class: 'acct-lbl' }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}

function contactRow(c = { p: 'instagram', v: '' }, onRemove) {
  const sel = h('select', { 'aria-label': t('acct.platform') }, ...PLATFORMS.map((p) => h('option', { value: p, selected: p === c.p }, PLAT_LABEL[p] ?? t('acct.other'))));
  const name = h('input', { type: 'text', maxlength: '20', placeholder: t('acct.other_name'), 'aria-label': t('acct.other_name'), value: c.n ?? '' });
  const val = h('input', { type: 'text', maxlength: '100', autocomplete: 'off', 'aria-label': t('acct.handle'), value: c.v ?? '' });
  const ph = () => { name.hidden = sel.value !== 'other'; val.placeholder = sel.value === 'email' ? 'nome@esempio.it' : sel.value === 'other' ? t('acct.handle') : '@' + t('acct.handle_ph'); };
  sel.onchange = ph; ph();
  const row = h('div', { class: 'acct-contact' }, sel, name, val, h('button', { type: 'button', class: 'btn ghost', 'aria-label': t('acct.remove'), title: t('acct.remove'), onclick: () => onRemove(row) }, '✕'));
  row.read = () => ({ p: sel.value, v: val.value, ...(sel.value === 'other' ? { n: name.value } : {}) });
  return row;
}

function profileView(wrap, me, o) {
  const a = o.cfg.acct;
  const msg = h('p', { class: 'acct-msg', role: 'status' });
  const inputs = {};
  const parts = [];
  if (me.status === 'del_req') {
    wrap.replaceChildren(h('h1', {}, t('acct.title')),
      h('div', { class: 'acct-danger' }, h('h2', {}, t('acct.del_pending')), h('p', {}, t('acct.del_pending_d', { d: fmtDay(me.del_req_at) })),
        h('button', { class: 'btn primary', onclick: async () => { const j = await A.api('/me/cancel-delete', {}); if (j.ok) { A.setMe(j.me); toast(t('acct.del_cancelled')); } else toast(errText(j.error)); } }, t('acct.del_cancel'))),
      h('p', {}, h('button', { class: 'btn', onclick: () => A.logout() }, t('acct.logout'))));
    return;
  }
  if (me.missing?.length) parts.push(h('p', { class: 'terms-note' }, t('acct.missing')));
  if (a.username !== 'off') {
    inputs.username = h('input', { type: 'text', maxlength: '21', autocomplete: 'username', spellcheck: 'false', autocapitalize: 'none', value: me.username ?? '', required: a.username === 'required' });
    inputs.show = h('input', { type: 'checkbox', checked: me.show_username });
    parts.push(field(t('acct.username') + (a.username === 'required' ? ' *' : ''), inputs.username, t('acct.username_hint')),
      h('label', { class: 'acct-check' }, inputs.show, ' ', t('acct.show_username')));
  }
  if (a.names !== 'off') {
    inputs.first = h('input', { type: 'text', maxlength: '40', autocomplete: 'given-name', value: me.first_name ?? '', required: a.names === 'required' });
    inputs.last = h('input', { type: 'text', maxlength: '40', autocomplete: 'family-name', value: me.last_name ?? '', required: a.names === 'required' });
    const star = a.names === 'required' ? ' *' : '';
    parts.push(h('div', { class: 'acct-two' }, field(t('acct.first') + star, inputs.first), field(t('acct.last') + star, inputs.last)), h('p', { class: 'hint' }, t('acct.private')));
  }
  let list;
  if (a.contacts) {
    list = h('div', { class: 'acct-contacts' });
    const add = h('button', { type: 'button', class: 'btn', onclick: () => { if (list.children.length < 3) list.append(contactRow(undefined, rm)); add.hidden = list.children.length >= 3; } }, '＋ ', t('acct.add_contact'));
    const rm = (row) => { row.remove(); add.hidden = list.children.length >= 3; };
    for (const c of me.contacts ?? []) list.append(contactRow(c, rm));
    add.hidden = list.children.length >= 3;
    parts.push(h('h2', {}, t('acct.contacts')), h('p', { class: 'hint' }, t('acct.contacts_hint')), list, add);
  }
  const save = h('button', { class: 'btn primary', onclick: async () => {
    const body = {};
    if (inputs.username) { body.username = inputs.username.value; body.show_username = inputs.show.checked; }
    if (inputs.first) { body.first_name = inputs.first.value; body.last_name = inputs.last.value; }
    if (list) body.contacts = [...list.children].map((r) => r.read());
    save.disabled = true; msg.textContent = t('acct.saving');
    const j = await A.api('/me', body);
    save.disabled = false;
    if (j.ok) { msg.textContent = ''; toast('✅ ' + t('acct.saved')); A.setMe(j.me); } else msg.textContent = '⚠️ ' + errText(j.error);
  } }, t('acct.save'));

  // eliminazione
  const delStones = a.delStones ? h('input', { type: 'checkbox' }) : null;
  const del = h('details', { class: 'acct-danger pf-del' }, h('summary', {}, t('acct.delete')),
    h('p', {}, t('acct.delete_d')),
    delStones ? h('label', { class: 'acct-check' }, delStones, ' ', t('acct.delete_stones')) : null,
    delStones ? h('p', { class: 'hint' }, t('acct.delete_stones_d')) : null,
    h('button', { class: 'btn danger', onclick: async () => {
      if (!confirm(t('acct.delete_confirm'))) return;
      const j = await A.api('/me/delete', { stones: !!delStones?.checked });
      if (j.ok) { A.setMe(j.me); toast(t('acct.del_sent')); } else toast(errText(j.error));
    } }, t('acct.delete_btn')));

  const newbie = !!me.missing?.length || (a.username !== 'off' && !me.username);
  const name = me.username ? '@' + me.username : [me.first_name, me.last_name].filter(Boolean).join(' ') || t('acct.title');
  const createOn = o.cfg?.screens?.create && o.cfg.screens.create !== 'hidden';
  // sezioni della pagina: un indice a lato (PC) o in alto (telefono) porta a ognuna
  const secs = [];
  const sec = (id, ico, title, ...body) => { const el = h('section', { class: 'acct-card pf-sec', id: 'pf-' + id }, h('h2', {}, h('span', { class: 'pf-ico', 'aria-hidden': 'true' }, ico), title), ...body); secs.push({ id, ico, title, el }); return el; };
  const admin = adminBox(me, () => renderAccount(wrap.parentNode, o));
  const profile = sec('profile', newbie ? '✨' : '👤', newbie ? t('acct.complete') : t('acct.profile'),
    newbie ? h('p', { class: 'hint' }, t('acct.complete_d')) : null,
    h('form', { class: 'acct-form', onsubmit: (e) => { e.preventDefault(); save.click(); } }, ...parts),
    h('div', { class: 'acct-actions' }, save), msg);
  if (newbie) profile.classList.add('acct-new');
  const fol = sec('follow', '🔔', t('fol.title'), followsBox(o));
  const tg = sec('tg', '✈️', t('tg.title'), telegramBox(me));
  const mine = createOn ? h('button', { class: 'acct-card acct-link', type: 'button', onclick: () => o.go('create') }, h('span', { class: 'ico', 'aria-hidden': 'true' }, '🎨'), h('span', {}, h('b', {}, t('cr.mine')), h('small', {}, t('cr.intro'))), h('span', { 'aria-hidden': 'true' }, '→')) : null;
  const acc = sec('account', '⚙️', t('acct.sec_account'),
    h('div', { class: 'acct-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => A.logout() }, '↩ ', t('acct.logout'))),
    del);
  const order = newbie ? [profile, fol, tg] : [fol, tg, profile];
  const go = (id) => wrap.querySelector('#pf-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const nav = h('nav', { class: 'pf-nav', 'aria-label': t('acct.title') },
    ...(admin ? [h('button', { type: 'button', onclick: () => admin.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, h('span', { 'aria-hidden': 'true' }, '🛡'), 'Admin')] : []),
    ...[...order.map((el) => secs.find((x) => x.el === el)), secs.find((x) => x.id === 'account')].map((x) => h('button', { type: 'button', onclick: () => go(x.id) }, h('span', { 'aria-hidden': 'true' }, x.ico), x.title)),
    ...(mine ? [h('button', { type: 'button', onclick: () => o.go('create') }, h('span', { 'aria-hidden': 'true' }, '🎨'), t('cr.mine'))] : []));
  const chips = h('div', { class: 'pf-chips' },
    h('span', { class: 'pf-chip' + (me.tg ? ' on' : '') }, me.tg ? '✈️ ' + t('acct.chip_tg_on') : '✈️ ' + t('acct.chip_tg_off')),
    me.username && me.show_username ? h('span', { class: 'pf-chip on' }, '🏷️ ' + t('acct.chip_credit')) : null);
  const side = h('aside', { class: 'pf-side' },
    h('div', { class: 'pf-id' },
      h('span', { class: 'acct-avatar', 'aria-hidden': 'true' }, [...(me.username || me.first_name || '?')][0].toUpperCase()),
      h('div', { class: 'acct-who' }, h('h1', {}, name), h('p', { class: 'hint' }, t('acct.since', { d: fmtDay(me.created_at) })))),
    chips, nav);
  wrap.classList.add('acct-on', 'pf');
  wrap.replaceChildren(side, h('div', { class: 'pf-main' }, ...[
    o.notice ? h('p', { class: 'terms-note' }, o.notice) : null,
    admin, ...order, mine, acc].filter(Boolean)));
}

/* ---------------- admin: collegamento e porta del pannello (solo italiano: lo usano solo gli admin) ----------------
   Il sito non decide niente: mostra il pulsante se il server dice «admin», e il server ricontrolla tutto.
   La sessione del pannello nasce sul dominio del Worker (cookie non leggibile da qui) e da un dispositivo
   nuovo serve anche la conferma su Telegram. */
function adminBox(me, redraw) {
  const link = sessionStorage.getItem('adminlink');
  const msg = h('p', { class: 'acct-msg', role: 'status' });
  if (link && /^[0-9a-f]{64}$/.test(link)) {
    const btn = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
      btn.disabled = true; msg.textContent = '…';
      const j = await A.api('/me/admin-link', { token: link });
      sessionStorage.removeItem('adminlink');
      if (!j.ok) { msg.textContent = j.error === 'link_expired' ? 'Link scaduto o già usato: chiedine uno nuovo al bot con /collegagoogle.' : errText(j.error); return; }
      const m = await A.loadMe(); if (m) A.setMe(m); toast('🛡 Collegato'); redraw();
    } }, '🔗 Collega');
    return h('section', { class: 'acct-card acct-admin' }, h('h2', {}, '🛡 Collega come admin'),
      h('p', {}, 'Questo account Google verrà collegato al tuo profilo admin di Telegram: da qui potrai aprire il pannello. Da ogni dispositivo nuovo il bot ti chiederà conferma.'),
      h('div', { class: 'acct-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => { sessionStorage.removeItem('adminlink'); redraw(); } }, 'Annulla'), btn), msg);
  }
  if (!me.admin) return null;
  import('./traffic.js').then((x) => x.markAdmin());   // gli admin non entrano nelle statistiche
  const btn = h('button', { class: 'btn primary', type: 'button', onclick: async () => {
    btn.disabled = true; msg.textContent = '…';
    const j = await A.api('/me/admin-door', {});
    btn.disabled = false;
    const base = String(CONFIG.WORKER_URL).replace(/\/$/, '') + '/admin/door#';
    if (j.ok && typeof j.url === 'string' && j.url.startsWith(base) && /^[0-9a-f]{64}$/.test(j.url.slice(base.length))) { msg.textContent = ''; location.href = j.url; }
    else msg.textContent = j.error === 'rate_door' ? 'Hai aperto il pannello troppe volte nell\'ultima ora (massimo 20): riprova più tardi o usa /login sul bot.' : 'Non disponibile: usa /login sul bot.';
  } }, '🛡 Apri il pannello admin');
  return h('section', { class: 'acct-card acct-admin' }, h('h2', {}, '🛡 Pannello admin'),
    h('p', { class: 'hint' }, 'Da un dispositivo nuovo ti chiederò conferma su Telegram.'), h('div', { class: 'acct-actions' }, btn), msg);
}

/* ---------------- notifiche Telegram ---------------- */
let poll = null;
function telegramBox(me) {
  const box = h('div', { class: 'acct-tg' });
  if (!me.tg_on) { box.append(h('p', {}, t('tg.soon'))); return box; }
  if (me.tg) {
    box.append(h('p', {}, '✅ ', t('tg.linked')), h('p', { class: 'hint' }, t('tg.linked_d')),
      h('button', { class: 'btn', onclick: async () => { if (!confirm(t('tg.unlink_q'))) return; const j = await A.api('/me/tg-unlink', {}); if (j.ok) A.setMe(j.me); } }, t('tg.unlink')));
    return box;
  }
  const area = h('div', {});
  const start = h('button', { class: 'btn primary', onclick: async () => {
    start.disabled = true;
    const j = await A.api('/me/tg-link', {});
    if (!j.ok || !/^https:\/\/t\.me\/[A-Za-z0-9_]{5,32}\?start=[0-9a-f]{32}$/.test(j.url || '')) { start.disabled = false; toast(t('acct.err.' + (j.error === 'rate_limited' ? 'rate_limited' : 'generic'))); return; }
    area.replaceChildren(
      h('ol', { class: 'acct-list' }, h('li', {}, t('tg.step1')), h('li', {}, h('b', {}, t('tg.step2'))), h('li', {}, t('tg.step3'))),
      h('a', { class: 'btn primary tg-open', href: j.url, target: '_blank', rel: 'noopener noreferrer' }, '✈️ ', t('tg.open', { bot: '@' + j.bot })),
      h('p', { class: 'hint', role: 'status' }, '⏳ ', t('tg.waiting')));
    clearInterval(poll);
    const until = Date.now() + 15 * 60e3;
    poll = setInterval(async () => {
      if (Date.now() > until || !A.isSignedIn()) { clearInterval(poll); return; }
      if (document.hidden) return;
      const m = await A.loadMe();
      if (m?.tg) { clearInterval(poll); toast('✅ ' + t('tg.linked')); A.setMe(m); }
    }, 4000);
  } }, '🔔 ', t('tg.enable'));
  area.append(h('p', {}, t('tg.why')), start);
  box.append(area);
  return box;
}

/* ---------------- pietre seguite ---------------- */
function followsBox(o) {
  const list = h('ul', { class: 'fol-list' }, h('li', { class: 'hint' }, t('acct.loading')));
  const inp = h('input', { type: 'text', maxlength: '8', autocapitalize: 'characters', spellcheck: 'false', placeholder: 'ST123', 'aria-label': t('fol.add_ph') });
  const draw = (ids) => list.replaceChildren(...(ids.length ? ids.map((id) => h('li', {},
    h('button', { class: 'link', onclick: () => o.openStone?.(id) }, '🪨 ', id),
    h('button', { class: 'btn ghost', 'aria-label': t('fol.unfollow') + ' ' + id, title: t('fol.unfollow'), onclick: async () => { if (await setFollow(id, false)) draw(await getFollows()); } }, '✕')))
    : [h('li', { class: 'hint' }, t('fol.none'))]));
  getFollows().then(draw);
  const add = async (e) => {
    e?.preventDefault();
    const id = inp.value.trim().toUpperCase();
    if (!ID_OK(id, CONFIG.ID_PATTERN)) { toast(t('fol.bad_id')); inp.focus(); return; }
    if (await setFollow(id, true)) { inp.value = ''; draw(await getFollows()); }
  };
  return h('div', { class: 'acct-fol' },
    h('p', { class: 'hint' }, t('fol.hint')),
    list,
    h('form', { class: 'fol-add', onsubmit: add }, inp, h('button', { class: 'btn', type: 'submit' }, '＋ ', t('fol.follow'))));
}
