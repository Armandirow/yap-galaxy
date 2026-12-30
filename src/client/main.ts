import '@fontsource/space-grotesk/500.css';
import '@fontsource/space-grotesk/700.css';
import '@fontsource/space-mono/400.css';
import { mount } from 'svelte';
import App from './App.svelte';
import { unlock } from './audio/engine.ts';
import './styles.css';

// Audio may only start from a gesture; the button that enters a sky counts.
for (const type of ['pointerdown', 'pointerup', 'keydown']) addEventListener(type, unlock, { capture: true });

mount(App, { target: document.getElementById('app')! });
