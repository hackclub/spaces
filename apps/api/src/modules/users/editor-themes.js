const LIGHT = { name: 'Default Light Modern' };
const DARK = { name: 'Default Dark Modern' };

export const EDITOR_THEMES = {
  light: LIGHT,
  dark: DARK,
  darkPurple: DARK,
  catppuccin: { name: 'Catppuccin Mocha', extension: 'Catppuccin.catppuccin-vsc' },
  nord: { name: 'Nord', extension: 'arcticicestudio.nord-visual-studio-code' },
  darkGradient: DARK,
  lgbtq: DARK,
  sunset: LIGHT,
  ocean: DARK,
  forest: DARK,
};

export const THEME_KEYS = Object.keys(EDITOR_THEMES);

export const editorThemeFor = (theme) => (theme && Object.hasOwn(EDITOR_THEMES, theme) ? EDITOR_THEMES[theme] : null);
