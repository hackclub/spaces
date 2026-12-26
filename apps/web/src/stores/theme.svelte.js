import { themes, defaultTheme } from '../themes.js';
import { updateUser } from '../lib/api/users.js';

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

  choose(name) {
    if (!themes[name]) return;
    this.set(name);
    updateUser({ theme: name }).catch((err) => console.error('Failed to save the theme:', err));
  }

  adoptAccount(saved) {
    if (saved && themes[saved]) {
      if (saved !== this.current) this.set(saved);
    } else {
      updateUser({ theme: this.current }).catch((err) => console.error('Failed to save the theme:', err));
    }
  }
}

export const theme = new ThemeState();
