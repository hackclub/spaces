import { writable } from 'svelte/store';

const ROUTES = [
  { path: '/', page: 'home', access: 'any' },
  { path: '/signin', page: 'signin', access: 'guest' },
  { path: '/signin/club', page: 'club-signin', access: 'guest' },
  { path: '/settings', page: 'settings', access: 'user' },
  { path: '/club', page: 'club', access: 'user' },
  { path: '/admin', page: 'admin', access: 'user', nested: true },
];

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
  const hash = new URLSearchParams(window.location.hash.slice(1));
  const query = new URLSearchParams(window.location.search);

  if (hash.get('oauth_success') === 'true') {
    history.replaceState(null, '', here());
    return;
  }

  const connectionResult = [...hash.keys()].some((key) => /^(hackatime|github)(_error)?$/.test(key));
  if (signedIn && connectionResult && window.location.pathname !== '/settings') {
    history.replaceState(null, '', `/settings${window.location.hash}`);
    url.set('/settings');
    return;
  }

  if (!signedIn && query.get('error')?.startsWith('oauth_') && matchRoute(here())?.page === 'home') {
    navigate(`/signin${window.location.search}`, { replace: true });
  }
}
