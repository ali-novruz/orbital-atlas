import './style.css';
import { App } from './app';
import { webglSupport } from './core/device';
import { applyDocumentMeta, tr } from './ui/i18n';

applyDocumentMeta();

/** No WebGL 2 (three.js needs it): an explanation instead of a black page. */
function showWebglError(detail?: string) {
  const s = tr();
  const box = document.createElement('main');
  box.className = 'webgl-error';
  box.setAttribute('role', 'alert');
  const h = document.createElement('h1');
  h.textContent = s.webglTitle;
  const p = document.createElement('p');
  p.textContent = s.webglBody;
  const ul = document.createElement('ul');
  for (const step of s.webglSteps) {
    const li = document.createElement('li');
    li.textContent = step;
    ul.append(li);
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.textContent = s.webglRetry;
  btn.onclick = () => location.reload();
  box.append(h, p, ul, btn);
  if (detail) {
    const d = document.createElement('p');
    d.className = 'webgl-detail';
    d.textContent = detail;
    box.append(d);
  }
  document.getElementById('scene')?.remove();
  document.body.append(box);
}

const canvas = document.getElementById('scene') as HTMLCanvasElement;
if (webglSupport() !== 'webgl2' || new URLSearchParams(location.search).has('nowebgl')) {
  showWebglError();
} else {
  let app: App | null = null;
  try {
    app = new App(canvas);
  } catch (e) {
    // The context can still fail to be created (GPU blocklisted, too many contexts, driver reset).
    console.error(e);
    showWebglError((e as Error).message);
  }
  app?.start().catch((e: Error) => {
    console.error(e);
    const boot = document.querySelector('.boot .inner');
    const msg = document.createElement('p');
    msg.className = 'fatal';
    msg.textContent = tr().fatalStart(e.message);
    (boot ?? document.body).append(msg);
  });
}
