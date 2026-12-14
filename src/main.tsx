import { render } from 'preact';
import { registerServiceWorker } from './pwa/register';
import { App } from './ui/App';
import './styles/fonts.css';
import './styles/base.css';

const root = document.getElementById('app');
if (!root) throw new Error('Missing #app root element');
render(<App />, root);
registerServiceWorker();
