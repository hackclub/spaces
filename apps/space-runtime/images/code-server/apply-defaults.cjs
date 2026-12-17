// Adds Spaces' default VS Code settings to the user's settings.json, each one
// only once: a setting the person already has is left alone, and one Spaces
// added before is never added again, so turning it off sticks.
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  // Spaces stop by themselves when idle, so save edits as you go.
  'files.autoSave': 'afterDelay',
};

const dir = process.env.SETTINGS_DIR || path.join(process.env.HOME, '.local/share/code-server/User');
const file = path.join(dir, 'settings.json');
const marker = path.join(dir, '.spaces-defaults');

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
  let done = [];
  try {
    done = JSON.parse(read(marker) || '[]');
  } catch {
    done = [];
  }
  if (!Array.isArray(done)) done = [];

  const text = read(file);
  let settings = {};
  if (text && text.trim()) {
    try {
      settings = JSON.parse(withoutComments(text));
    } catch {
      return 'settings unreadable';
    }
    if (!settings || typeof settings !== 'object' || Array.isArray(settings)) return 'settings unreadable';
  }

  const pending = Object.keys(DEFAULTS).filter((key) => !done.includes(key));
  if (!pending.length) return 'nothing to add';
  const missing = pending.filter((key) => !(key in settings));

  if (missing.length) {
    const lines = missing.map((key) => `  ${JSON.stringify(key)}: ${JSON.stringify(DEFAULTS[key])}`).join(',\n');
    let updated;
    if (!text || !text.trim()) {
      updated = `{\n${lines}\n}\n`;
    } else {
      const open = text.indexOf('{');
      const rest = text.slice(open + 1);
      const empty = /^\s*\}/.test(withoutComments(rest));
      updated = `${text.slice(0, open + 1)}\n${lines}${empty ? '' : ','}${rest}`;
    }
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, updated);
  }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(marker, JSON.stringify([...done, ...pending]));
  return missing.length ? `added ${missing.join(', ')}` : 'kept own settings';
};

console.log(apply());
