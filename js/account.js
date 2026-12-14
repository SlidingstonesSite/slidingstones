// Schermata «Account»: accesso con Google, profilo, eliminazione dell'account.
// Tutto ciò che si scrive qui viene ricontrollato dal Worker (lunghezze, caratteri ammessi).
import { h, toast } from './util.js';
import { t, getLang } from './i18n.js';
import * as A from './auth.js';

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
  if (!A.isSignedIn()) return signInView(wrap, o);
  wrap.append(h('p', { class: 'hint' }, t('acct.loading')));
  const me = A.getMe() ?? await A.loadMe();
  if (!me) { if (!A.isSignedIn()) return renderAccount(root, o); wrap.replaceChildren(h('p', {}, errText('network'))); return; }
  profileView(wrap, me, o);
}

function signInView(wrap, o) {
  const box = h('div', { class: 'acct-gbtn', 'aria-live': 'polite' }, h('p', { class: 'hint' }, t('acct.loading')));
  const msg = h('p', { class: 'acct-msg', role: 'status' });
  wrap.replaceChildren(
    h('h1', {}, t('acct.title')),
    o.notice ? h('p', { class: 'terms-note' }, o.notice) : null,
    h('p', {}, t('acct.why')),
    h('ul', { class: 'acct-list' }, h('li', {}, t('acct.p_anon')), h('li', {}, t('acct.p_google')), h('li', {}, t('acct.p_delete'))),
    box, msg,
    h('p', { class: 'hint' }, t('acct.accept'), ' ', h('a', { href: '#/terms' }, t('nav.terms')), '.'));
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
  parts.push(h('p', { class: 'acct-tg' }, '✈️ ', t('acct.telegram_soon')));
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
  const del = h('details', { class: 'acct-danger' }, h('summary', {}, t('acct.delete')),
    h('p', {}, t('acct.delete_d')),
    delStones ? h('label', { class: 'acct-check' }, delStones, ' ', t('acct.delete_stones')) : null,
    delStones ? h('p', { class: 'hint' }, t('acct.delete_stones_d')) : null,
    h('button', { class: 'btn danger', onclick: async () => {
      if (!confirm(t('acct.delete_confirm'))) return;
      const j = await A.api('/me/delete', { stones: !!delStones?.checked });
      if (j.ok) { A.setMe(j.me); toast(t('acct.del_sent')); } else toast(errText(j.error));
    } }, t('acct.delete_btn')));

  wrap.replaceChildren(
    h('h1', {}, t('acct.title')),
    h('p', { class: 'hint' }, t('acct.since', { d: fmtDay(me.created_at) })),
    h('form', { class: 'acct-form', onsubmit: (e) => { e.preventDefault(); save.click(); } }, ...parts),
    h('div', { class: 'acct-actions' }, save, h('button', { class: 'btn', onclick: () => A.logout() }, t('acct.logout'))), msg,
    del);
}
