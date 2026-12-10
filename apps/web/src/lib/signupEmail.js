const KEY = 'spaces-signup-email';

/** @param {string} email */
export function rememberSignupEmail(email) {
  try {
    sessionStorage.setItem(KEY, email);
  } catch {
    return;
  }
}

export function signupEmail() {
  try {
    return sessionStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}
