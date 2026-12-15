// Schermata «Sondaggi»: li creano gli admin (scheda 🗳️). Si vota una volta: con l'account una per persona,
// senza account una per dispositivo (con il controllo anti-robot). Il voto è anonimo.
import { h } from './util.js';
import { t, nf, getLang } from './i18n.js';
import { CONFIG } from './config.js';
import { api, isSignedIn } from './auth.js';
import { photoIndex, smallImg } from './core.js';

const W = () => CONFIG.WORKER_URL.replace(/\/$/, '');
const DEV = 'poll.dev';
/** Codice casuale del dispositivo: serve solo a non far votare due volte dallo stesso browser. */
function device() {
  try {
    let v = localStorage.getItem(DEV);
    if (!/^[0-9a-f]{32}$/.test(v || '')) { v = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem(DEV, v); }
    return v;
  } catch { return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join(''); }
}
const when = (ts) => new Date(ts * 1000).toLocaleString(getLang(), { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const day = (ts) => new Date(ts * 1000).toLocaleDateString(getLang(), { day: 'numeric', month: 'long', year: 'numeric' });

let tsLoad = null;
function loadTurnstile() {
  tsLoad ??= new Promise((res) => {
    if (window.turnstile) return res();
    const s = Object.assign(document.createElement('script'), { src: 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', async: true, onload: res, onerror: res });
    document.head.append(s);
  });
  return tsLoad;
}

/**
 * @param o.go        naviga a una schermata
 * @param o.openStone apre il viaggio di una pietra
 */
export async function renderPolls(root, app, o) {
  root.replaceChildren(h('div', { class: 'pl' }, h('h1', {}, '🗳️ ', t('nav.polls')), h('p', { class: 'hint' }, t('pl.loading'))));
  let list = [], voted = {};
  try {
    const r = await fetch(W() + '/api/polls', { credentials: 'omit', mode: 'cors' });
    const j = await r.json(); if (!j.ok) throw new Error('x');
    list = j.polls;
  } catch {
    root.replaceChildren(h('div', { class: 'pl' }, h('h1', {}, '🗳️ ', t('nav.polls')), h('p', {}, t('pl.err_load'))));
    return;
  }
  if (list.some((p) => p.state === 'live')) {
    const s = await api('/poll-status', { device: device() });
    if (s.ok) voted = s.voted || {};
  }
  const stone = (id) => app.byId?.get(id);
  const thumb = (id) => { const s = stone(id); return s ? smallImg(s.stops[photoIndex(s)]) : ''; };
  const optLabel = (p, k) => (p.type === 'free' ? p.opts.find((x) => x.k === k)?.label || k : k);

  /** Risultati: barre orizzontali, numeri sempre scritti accanto. */
  const results = (p) => {
    if (p.winner) {
      return p.winner.length
        ? h('p', { class: 'pl-win' }, '🏆 ', t(p.winner.length > 1 ? 'pl.winners' : 'pl.winner'), ' ', h('b', {}, p.winner.map((k) => optLabel(p, k)).join(', ')))
        : h('p', { class: 'hint' }, t('pl.no_votes'));
    }
    if (!p.counts) return h('p', { class: 'hint' }, t(p.results === 'never' ? 'pl.res_never' : 'pl.res_end'));
    if (!p.total) return h('p', { class: 'hint' }, t('pl.no_votes'));
    const keys = p.type === 'all' ? Object.keys(p.counts) : p.opts.map((x) => x.k);
    const rows = keys.map((k) => [k, p.counts[k] || 0]).sort((a, b) => b[1] - a[1]);
    const max = Math.max(1, ...rows.map((r) => r[1]));
    return h('div', { class: 'pl-res' },
      ...rows.map(([k, n], i) => h('div', { class: 'pl-bar' + (i === 0 && n === max ? ' top' : '') },
        h('span', { class: 'pl-bl' }, p.type !== 'free' && thumb(k) ? h('img', { src: thumb(k), alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : null, optLabel(p, k)),
        h('span', { class: 'pl-track' }, n ? h('span', { class: 'pl-fill', style: `width:${Math.max(2, (n / max) * 100)}%` }) : null),
        h('span', { class: 'pl-bn' }, `${nf(Math.round((n / p.total) * 100))}% · ${nf(n)}`))),
      h('p', { class: 'hint pl-tot' }, t(p.total === 1 ? 'pl.total1' : 'pl.total', { n: nf(p.total) })));
  };

  /** Scelta e voto per un sondaggio in corso. */
  const ballot = (p, card) => {
    const sel = new Set();
    const err = h('p', { class: 'pl-err', role: 'status' });
    const btn = h('button', { class: 'btn primary', disabled: true }, t('pl.vote'));
    const tsBox = h('div', { class: 'pl-ts' });
    let tsId = null, token = '';
    const needTs = () => !isSignedIn();
    const mountTs = async () => {
      if (tsId !== null || !needTs()) return;
      tsId = -1;
      await loadTurnstile();
      if (!window.turnstile) { err.textContent = t('pl.err_captcha'); return; }
      tsId = window.turnstile.render(tsBox, { sitekey: CONFIG.TURNSTILE_SITEKEY, callback: (tk) => { token = tk; sync(); }, 'expired-callback': () => { token = ''; sync(); } });
    };
    const sync = () => {
      btn.disabled = !sel.size || (needTs() && !token);
      for (const b of card.querySelectorAll('[data-k]')) { const on = sel.has(b.dataset.k); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); }
      hint.textContent = p.multi > 1 ? t('pl.pick_n', { n: nf(sel.size), m: nf(p.multi) }) : '';
    };
    const toggle = (k) => {
      if (sel.has(k)) sel.delete(k);
      else if (p.multi === 1) { sel.clear(); sel.add(k); }
      else if (sel.size < p.multi) sel.add(k);
      else { err.textContent = t('pl.max', { m: nf(p.multi) }); return; }
      err.textContent = ''; sync(); mountTs();
    };
    const hint = h('p', { class: 'hint pl-pick' });
    let choices;
    if (p.type === 'free') {
      choices = h('div', { class: 'pl-free' }, ...p.opts.map((x) => h('button', { type: 'button', class: 'pl-opt' + (x.img ? ' has-img' : ''), dataset: { k: x.k }, 'aria-pressed': false, onclick: () => toggle(x.k) },
        x.img ? h('img', { src: `${W()}/pimg/${x.img}.jpg`, alt: '', loading: 'lazy', decoding: 'async' }) : null,
        h('span', {}, x.label))));
    } else if (p.type === 'all') {
      const inp = h('input', { class: 'pl-id', placeholder: t('pl.id_ph'), autocapitalize: 'characters', 'aria-label': t('pl.id_ph'), maxlength: 12 });
      const chips = h('div', { class: 'pl-chips' });
      const add = () => {
        const id = inp.value.trim().toUpperCase(); if (!id) return;
        if (!stone(id)) { err.textContent = t('pl.unknown', { id }); return; }
        if (!sel.has(id)) toggle(id);
        inp.value = ''; draw();
      };
      const draw = () => chips.replaceChildren(...[...sel].map((id) => h('span', { class: 'pl-chip' },
        thumb(id) ? h('img', { src: thumb(id), alt: '', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : null, id,
        h('button', { type: 'button', 'aria-label': t('pl.remove', { id }), onclick: () => { sel.delete(id); draw(); sync(); } }, '✕'))));
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
      choices = h('div', {}, h('div', { class: 'pl-add' }, inp, h('button', { type: 'button', class: 'btn', onclick: add }, t('pl.add'))), chips);
    } else {
      choices = h('div', { class: 'pl-grid' + (p.type === 'photo' ? ' big' : '') }, ...p.opts.map((x) => {
        const src = thumb(x.k);
        return h('div', { class: 'pl-cell' },
          h('button', { type: 'button', class: 'pl-opt', dataset: { k: x.k }, 'aria-pressed': false, onclick: () => toggle(x.k) },
            src ? h('img', { src, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }) : h('span', { class: 'pl-noimg' }, '🪨'),
            h('span', {}, x.k)),
          stone(x.k) ? h('button', { type: 'button', class: 'link pl-see', onclick: () => o.openStone(x.k) }, t('pl.see')) : null);
      }));
    }
    btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      btn.disabled = true; err.textContent = t('pl.sending');
      const r = await api('/vote', { poll: p.id, opts: [...sel], device: device(), ...(needTs() ? { turnstile: token } : {}) });
      if (r.ok || r.error === 'already') {
        voted[p.id] = r.opts || [...sel];
        Object.assign(p, { counts: r.counts, total: r.total, winner: r.winner });
        card.replaceWith(pollCard(p));
        return;
      }
      if (tsId >= 0 && window.turnstile) { window.turnstile.reset(tsId); token = ''; }
      err.textContent = t('pl.err_' + ({ closed: 'closed', need_account: 'account', captcha: 'captcha', rate_limited: 'limit', bad_choice: 'choice' }[r.error] || 'net'));
      sync();
    });
    return h('div', { class: 'pl-ballot' }, h('p', { class: 'hint' }, t(p.multi > 1 ? 'pl.choose_n' : 'pl.choose1', { m: nf(p.multi) })), choices, hint, tsBox, h('div', { class: 'pl-acts' }, btn), err);
  };

  const pollCard = (p) => {
    const card = h('article', { class: 'pl-card pl-' + p.state });
    const mine = voted[p.id];
    let body;
    if (p.state === 'soon') body = h('p', { class: 'hint' }, t('pl.starts', { d: when(p.start_at) }));
    else if (p.state === 'live' && !mine && p.audience === 'account' && !isSignedIn()) {
      body = h('div', { class: 'pl-need' }, h('p', {}, t('pl.need_account')), h('button', { class: 'btn primary', onclick: () => o.go('account') }, '👤 ', t('pl.sign_in')));
    } else if (p.state === 'live' && !mine) body = ballot(p, card);
    else {
      body = h('div', {},
        mine ? h('p', { class: 'pl-done' }, '✅ ', t('pl.voted'), mine.length ? ': ' + mine.map((k) => optLabel(p, k)).join(', ') : '') : null,
        results(p));
    }
    card.append(
      h('header', {},
        h('h2', {}, p.title),
        h('p', { class: 'pl-when' }, h('span', { class: 'ev-badge' }, t('pl.' + p.state)), ' ',
          p.state === 'live' ? t('pl.until', { d: when(p.end_at) }) : p.state === 'past' ? t('pl.ended', { d: day(p.end_at) }) : '',
          p.audience === 'account' ? h('span', { class: 'pl-aud' }, ' · 👤 ', t('pl.acct_only')) : null)),
      ...(p.text ? [h('p', { class: 'pl-text' }, p.text)] : []),
      ...(p.state === 'live' && p.results === 'live' && !mine && p.counts ? [h('details', { class: 'pl-peek' }, h('summary', {}, t('pl.peek')), results(p))] : []),
      body);
    return card;
  };

  const live = list.filter((p) => p.state === 'live'), soon = list.filter((p) => p.state === 'soon'), past = list.filter((p) => p.state === 'past');
  const sec = (key, arr) => (arr.length ? [h('h2', { class: 'pl-sec' }, t(key)), ...arr.map(pollCard)] : []);
  root.replaceChildren(h('div', { class: 'pl' },
    h('h1', {}, '🗳️ ', t('nav.polls')),
    h('p', { class: 'hint' }, t('pl.lead')),
    ...(list.length ? [...sec('pl.sec_live', live), ...sec('pl.sec_soon', soon.reverse()), ...sec('pl.sec_past', past)] : [h('p', {}, t('pl.empty'))])));
}
