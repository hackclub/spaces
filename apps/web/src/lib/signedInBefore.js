const KEY = 'spaces-signed-in-before';

export function rememberSignedIn() {
  try {
    localStorage.setItem(KEY, '1');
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
