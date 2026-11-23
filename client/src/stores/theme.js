import { writable } from 'svelte/store';
import { themes, defaultTheme } from '../themes.js';

const getInitialTheme = () => {
  try {
    const saved = localStorage.getItem('theme');
    return saved && themes[saved] ? saved : defaultTheme;
  } catch {
    return defaultTheme;
  }
};

export const currentTheme = writable(getInitialTheme());

export const applyTheme = (themeName) => {
  document.documentElement.setAttribute('data-theme', themes[themeName] ? themeName : defaultTheme);
};

export const setTheme = (themeName) => {
  if (!themes[themeName]) return;
  currentTheme.set(themeName);
  try {
    localStorage.setItem('theme', themeName);
  } catch {}
  applyTheme(themeName);
};

applyTheme(getInitialTheme());
