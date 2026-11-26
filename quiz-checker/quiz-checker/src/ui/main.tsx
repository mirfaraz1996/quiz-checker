import { render } from 'preact';
import { App } from './App';
import { load } from '../store';
import './style.css';

const root = document.getElementById('app')!;
load().then(
  () => render(<App />, root),
  (e: Error) => (root.innerHTML = `<p class="fatal">${e.message}</p>`),
);
