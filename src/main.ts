import './style.css';
import { App } from './app';

const canvas = document.getElementById('scene') as HTMLCanvasElement;
const app = new App(canvas);
app.start().catch((e: Error) => {
  console.error(e);
  const boot = document.querySelector('.boot .inner');
  const msg = document.createElement('p');
  msg.className = 'fatal';
  msg.textContent = `Orbital Atlas could not start: ${e.message}. Check that the server is running and reload.`;
  (boot ?? document.body).append(msg);
});
