const fs = require('fs');
const path = require('path');

const dir = process.env.SETTINGS_DIR || path.join(process.env.HOME, '.local/share/code-server/User');
const file = path.join(dir, 'settings.json');
const marker = path.join(dir, '.spaces-theme');
const wanted = process.env.THEME_NAME;

const read = (target) => {
  try {
    return fs.readFileSync(target, 'utf8');
  } catch {
    return null;
  }
};

const withoutComments = (text) => {
  let out = '';
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (inString) {
      out += char;
      if (char === '\\') out += text[++i] ?? '';
      else if (char === '"') inString = false;
    } else if (char === '"') {
      inString = true;
      out += char;
    } else if (char === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (char === '/' && text[i + 1] === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
    } else {
      out += char;
    }
  }
  return out.replace(/,(\s*[}\]])/g, '$1');
};

const apply = () => {
  if (!wanted) return 'no theme';
  const text = read(file);
  const lastSet = (read(marker) || '').trim();
  let current;
  if (text && text.trim()) {
    let settings;
    try {
      settings = JSON.parse(withoutComments(text));
    } catch {
      return 'settings unreadable';
    }
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return 'settings unreadable';
    current = settings['workbench.colorTheme'];
  }

  if (current !== undefined && current !== lastSet) return 'kept own theme';

  fs.mkdirSync(dir, { recursive: true });
  if (current !== wanted) {
    const value = JSON.stringify(wanted);
    let updated;
    if (!text || !text.trim()) {
      updated = `{\n  "workbench.colorTheme": ${value}\n}\n`;
    } else if (current !== undefined) {
      updated = text.replace(/("workbench\.colorTheme"\s*:\s*)"(?:[^"\\]|\\.)*"/, (match, key) => key + value);
    } else {
      const open = text.indexOf('{');
      const rest = text.slice(open + 1);
      const empty = /^\s*\}/.test(withoutComments(rest));
      updated = `${text.slice(0, open + 1)}\n  "workbench.colorTheme": ${value}${empty ? '' : ','}${rest}`;
    }
    fs.writeFileSync(file, updated);
  }
  fs.writeFileSync(marker, wanted);
  return 'applied';
};

console.log(apply());
