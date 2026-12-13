// Fotocamera dentro la pagina (getUserMedia): funziona anche dove l'attributo "capture" viene ignorato
// (Firefox, alcuni Android, browser interni delle app). Restituisce un Blob JPEG, oppure null se annullato.
// Se la fotocamera non è disponibile o il permesso è negato, rifiuta con 'unavailable' e il chiamante
// ripiega sul selettore di file.
import { h } from './util.js';
import { t } from './i18n.js';

export const cameraSupported = () => !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;

export function openCamera() {
  return new Promise(async (resolve, reject) => {
    if (!cameraSupported()) return reject(new Error('unavailable'));
    let stream = null, facing = 'environment', done = false;
    const video = h('video', { class: 'cam-video', playsinline: true, muted: true, autoplay: true });
    const hint = h('p', { class: 'cam-hint' }, t('cam.hint'));
    const shot = h('button', { type: 'button', class: 'cam-shot', 'aria-label': t('cam.shoot') });
    const flip = h('button', { type: 'button', class: 'cam-btn', 'aria-label': t('cam.switch') }, '🔄');
    const close = h('button', { type: 'button', class: 'cam-btn', 'aria-label': t('common.close') }, '✕');
    const root = h('div', { class: 'cam', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('submit.camera') },
      video, hint, h('div', { class: 'cam-bar' }, close, shot, flip));
    const stop = () => stream?.getTracks().forEach((tr) => tr.stop());
    const finish = (v, err) => {
      if (done) return; done = true; stop(); root.remove(); document.removeEventListener('keydown', onKey);
      err ? reject(err) : resolve(v);
    };
    const onKey = (e) => { if (e.key === 'Escape') finish(null); };
    async function start() {
      stop();
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
      } catch (e) {
        return finish(null, new Error('unavailable'));
      }
      video.srcObject = stream; video.muted = true;
      try { await video.play(); } catch { /* alcuni browser partono da soli */ }
    }
    shot.addEventListener('click', () => {
      const w = video.videoWidth, hh = video.videoHeight; if (!w || !hh) return;
      const c = document.createElement('canvas'); c.width = w; c.height = hh;
      c.getContext('2d').drawImage(video, 0, 0, w, hh);
      c.toBlob((b) => finish(b ? new File([b], 'camera.jpg', { type: 'image/jpeg' }) : null), 'image/jpeg', 0.92);
    });
    flip.addEventListener('click', () => { facing = facing === 'environment' ? 'user' : 'environment'; start(); });
    close.addEventListener('click', () => finish(null));
    document.addEventListener('keydown', onKey);
    document.body.append(root);
    await start();
    if (!done) shot.focus();
  });
}
