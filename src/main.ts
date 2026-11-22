import './style.css';
import { App } from './app';
import { applyDocumentMeta, tr } from './ui/i18n';

applyDocumentMeta();
const canvas = document.getElementById('scene') as HTMLCanvasElement;
const app = new App(canvas);
app.start().catch((e: Error) => {
  console.error(e);
  const boot = document.querySelector('.boot .inner');
  const msg = document.createElement('p');
  msg.className = 'fatal';
  msg.textContent = tr().fatalStart(e.message);
  (boot ?? document.body).append(msg);
});
