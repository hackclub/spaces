import { writable } from 'svelte/store';

const ROUTES = [
  { path: '/', page: 'home', access: 'any' },
  { path: '/signin', page: 'signin', access: 'guest' },
  { path: '/signin/club', page: 'club-signin', access: 'guest' },
  { path: '/signup', page: 'signup', access: 'guest' },
  { path: '/join', page: 'join', access: 'any' },
  { path: '/settings', page: 'settings', access: 'user' },
  { path: '/club', page: 'club', access: 'user' },
  { path: '/open', page: 'open', access: 'user', nested: true },
  { path: '/admin', page: 'admin', access: 'user', nested: true },
];

const RETURN_KEY = 'spaces-after-sign-in';

export function rememberReturn(path) {
  try {
    sessionStorage.setItem(RETURN_KEY, path);
  } catch {
    return;
  }
}

export function takeReturn() {
  try {
    const path = sessionStorage.getItem(RETURN_KEY);
    sessionStorage.removeItem(RETURN_KEY);
    return path?.startsWith('/') && !path.startsWith('//') ? path : null;
  } catch {
    return null;
  }
}

const connectionResult = () =>
  [...new URLSearchParams(window.location.hash.slice(1)).keys()].some((key) =>
    /^(hackatime|github)(_error)?$/.test(key),
  );

export const justSignedIn = () => new URLSearchParams(window.location.hash.slice(1)).get('oauth_success') === 'true';

export function leavesHomeOnLoad() {
  try {
    if (sessionStorage.getItem(RETURN_KEY)) return true;
  } catch {}
  return connectionResult() || new URLSearchParams(window.location.search).has('error');
}

const here = () => window.location.pathname + window.location.search;

export const url = writable(here());

window.addEventListener('popstate', () => url.set(here()));

export function navigate(to, { replace = false } = {}) {
  if (to !== here()) history[replace ? 'replaceState' : 'pushState'](null, '', to);
  url.set(to);
}

export function matchRoute(value) {
  const path = new URL(value, window.location.origin).pathname.replace(/\/+$/, '') || '/';
  return ROUTES.find((route) => route.path === path || (route.nested && path.startsWith(`${route.path}/`))) ?? null;
}

export function handleOAuthReturn(signedIn) {
  const query = new URLSearchParams(window.location.search);

  if (justSignedIn()) {
    history.replaceState(null, '', here());
    return;
  }

  if (signedIn && connectionResult() && window.location.pathname !== '/settings') {
    history.replaceState(null, '', `/settings${window.location.hash}`);
    url.set('/settings');
    return;
  }

  if (!signedIn && query.get('error')?.startsWith('oauth_') && matchRoute(here())?.page === 'home') {
    navigate(`/signin${window.location.search}`, { replace: true });
  }
}
