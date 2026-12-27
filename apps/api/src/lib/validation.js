export const EMAIL_MAX_LENGTH = 254;
export const EMAIL_REGEX = /^[^\s@]{1,64}@[^\s@.]{1,63}(?:\.[^\s@.]{1,63}){1,10}$/;
export const USERNAME_REGEX = /^[a-zA-Z0-9_-]{3,30}$/;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72;

export const maskEmail = (email) => {
  if (typeof email !== 'string') return email ?? null;
  const at = email.lastIndexOf('@');
  if (at < 1) return email;
  return `${email[0]}***${email.slice(at)}`;
};

export const maskSignInEmail = (address) => `${address[0]}*****@*****`;

export const likePattern = (text) => `%${text.toLowerCase().replace(/[\\%_]/g, (char) => `\\${char}`)}%`;

export const hostnameOf = (address) => {
  const text = String(address ?? '')
    .trim()
    .replace(/\[\.\]|\(\.\)/g, '.')
    .replace(/^hxxp/i, 'http');
  try {
    const { hostname } = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    return hostname.includes('.') ? hostname : null;
  } catch {
    return null;
  }
};

export function normalizeEmail(email) {
  if (!email || typeof email !== 'string') return null;
  return email.trim().toLowerCase();
}

const GMAIL_DOMAINS = ['gmail.com', 'googlemail.com'];

export const emailDomains = (email) => {
  const domain = normalizeEmail(email).split('@').at(-1);
  return GMAIL_DOMAINS.includes(domain) ? GMAIL_DOMAINS : [domain];
};

export const mailboxOf = (email) => {
  const address = normalizeEmail(email);
  const at = address.lastIndexOf('@');
  const [domain] = emailDomains(address);
  const name = address.slice(0, at);
  const base = name.split('+')[0] || name;
  return `${domain === GMAIL_DOMAINS[0] ? base.replaceAll('.', '') : base}@${domain}`;
};

export const sameMailbox = (one, other) => mailboxOf(one) === mailboxOf(other);

export const EXTENSION_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]*\.[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
export const MAX_EXTENSIONS = 30;

export function validateExtensionList(value) {
  if (value === null || value === '') return { valid: true, normalized: null };
  if (typeof value !== 'string') return { valid: false, message: 'Extensions must be a list of IDs' };
  const seen = new Set();
  const ids = [];
  for (const line of value.split(/\r?\n/)) {
    const id = line.trim();
    if (!id) continue;
    if (id.length > 128 || !EXTENSION_ID_REGEX.test(id)) {
      return { valid: false, message: `"${id.slice(0, 60)}" isn't an extension ID. IDs look like publisher.name` };
    }
    if (seen.has(id.toLowerCase())) continue;
    seen.add(id.toLowerCase());
    ids.push(id);
  }
  if (ids.length > MAX_EXTENSIONS) {
    return { valid: false, message: `You can add up to ${MAX_EXTENSIONS} extensions` };
  }
  return { valid: true, normalized: ids.length ? ids.join('\n') : null };
}
