import { themes, defaultTheme } from '../themes.js';

function savedTheme() {
  try {
    const saved = localStorage.getItem('theme');
    return saved && themes[saved] ? saved : defaultTheme;
  } catch {
    return defaultTheme;
  }
}

class ThemeState {
  current = $state(savedTheme());

  constructor() {
    this.apply();
  }

  apply() {
    document.documentElement.setAttribute('data-theme', this.current);
  }

  set(name) {
    if (!themes[name]) return;
    this.current = name;
    try {
      localStorage.setItem('theme', name);
    } catch {}
    this.apply();
  }
}

export const theme = new ThemeState();
