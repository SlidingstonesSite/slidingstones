// Pietre seguite: pulsante «🔔 Segui» (scheda della pietra, fine invio) e stato condiviso.
// Le notifiche arrivano dal bot Telegram degli utenti, solo quando una nuova tappa viene pubblicata dagli admin.
import { h, toast } from './util.js';
import { t } from './i18n.js';
import * as A from './auth.js';

let ids = null, loading = null, hooks = { go: () => {}, acctOn: () => false };
const listeners = new Set();
export const setFollowHooks = (o) => { hooks = { ...hooks, ...o }; };
export const onFollows = (fn) => listeners.add(fn);
A.onAuth(() => { ids = null; loading = null; });

export async function getFollows() {
  if (!A.isSignedIn()) return [];
  if (ids) return ids;
  loading ??= A.api('/me/follows').then((j) => { ids = j.ok ? j.ids : []; return ids; }).finally(() => { loading = null; });
  return loading;
}
export async function setFollow(id, on) {
  const j = await A.api('/me/follow', { id, on });
  if (j.ok) { ids = j.ids; listeners.forEach((fn) => fn(ids)); }
  else toast(t(j.error === 'too_many' ? 'fol.too_many' : j.error === 'bad_id' ? 'fol.bad_id' : 'acct.err.generic'));
  return j.ok;
}

/** Pulsante segui/non seguire per una pietra. null se gli account sono spenti. */
export function followButton(id, { big = false } = {}) {
  if (!hooks.acctOn()) return null;
  const wrap = h('span', { class: 'fol' + (big ? ' big' : '') });
  const draw = (on) => {
    const b = h('button', { type: 'button', class: 'btn' + (on ? ' on' : big ? ' primary' : ''), 'aria-pressed': on,
      onclick: async () => {
        if (!A.isSignedIn()) { hooks.go('account', { notice: t('fol.need_login') }); return; }
        b.disabled = true;
        if (await setFollow(id, !on)) {
          draw(!on);
          if (!on) {
            const me = A.getMe() ?? await A.loadMe();
            toast(me && !me.tg && me.tg_on ? t('fol.added_tg') : t('fol.added', { id }));
          }
        } else b.disabled = false;
      } }, on ? '🔔 ' + t('fol.following') : '🔕 ' + t('fol.follow'));
    wrap.replaceChildren(b);
  };
  draw(false);
  getFollows().then((l) => draw(l.includes(id)));
  return wrap;
}

/** Riquadro mostrato a fine invio: «vuoi un avviso quando verrà ritrovata?». */
export function followPrompt(id) {
  if (!hooks.acctOn()) return null;
  if (!A.isSignedIn()) return h('p', { class: 'hint fol-ask' }, '🔔 ', t('fol.ask_login'));
  return h('div', { class: 'fol-ask' }, h('p', {}, t('fol.ask', { id })), followButton(id, { big: true }));
}
