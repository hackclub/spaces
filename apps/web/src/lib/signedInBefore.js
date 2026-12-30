const KEY = 'spaces-signed-in-before';
const SINCE_KEY = 'spaces-signed-in-since';
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;

export function mayBeSignedIn() {
  try {
    const since = Number(localStorage.getItem(SINCE_KEY));
    return since > 0 && Date.now() - since < SESSION_MS;
  } catch {
    return false;
  }
}

export function rememberSignedIn() {
  try {
    localStorage.setItem(KEY, '1');
    if (!mayBeSignedIn()) localStorage.setItem(SINCE_KEY, String(Date.now()));
  } catch {
    return;
  }
}

export function forgetSession() {
  try {
    localStorage.removeItem(SINCE_KEY);
  } catch {
    return;
  }
}

export function signedInBefore() {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
