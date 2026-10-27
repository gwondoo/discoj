import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {Discoj} from './discoj.ts';
import {App} from './App.tsx';
import '@fontsource/jua';
import '@fontsource/gowun-dodum';
import './tokens.css';
import './styles.css';
import {desktopLayout} from './lib/layout-client.ts';

document.documentElement.classList.toggle('desktop-layout', desktopLayout(
  new URLSearchParams(location.search).get('platform'), matchMedia('(pointer: coarse)').matches,
));

// Dev-only comparison flags for decisions held until the v2 first pass is done (DESIGN-v2.md 8):
// ?dock docks K.K.'s full dialogue at the bottom center; ?palette=wood|mint|sunset swaps the app colors.
if (import.meta.env.DEV) {
  const params = new URLSearchParams(location.search);
  document.documentElement.classList.toggle('dock-dialogue', params.has('dock'));
  const palette = params.get('palette');
  if (palette) document.documentElement.dataset.palette = palette;
}

const app = new Discoj();
createRoot(document.getElementById('root')!).render(<StrictMode><App app={app}/></StrictMode>);

if (import.meta.env.DEV && new URLSearchParams(location.search).has('preview')) {
  void import('./preview.ts').then(({showPreview}) => showPreview(app));
} else {
  void app.start();
}
