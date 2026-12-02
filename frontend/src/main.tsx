import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import {App} from './app/app';
import {applyTheme} from './design/apply-theme';
import {THEME} from './design/themes';
import './index.css';

// Set the theme before the first render, so the page never paints without its colours.
applyTheme(document.documentElement, THEME);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
