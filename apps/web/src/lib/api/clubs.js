import { request } from './client.js';

export const getMyClub = () => request('/clubs/me');

export const getMyClubShips = () => request('/clubs/me/ships');

export const linkClub = () => request('/clubs/link', { method: 'POST' });

export const unlinkClub = () =>
  request('/clubs/unlink', { method: 'POST', fallback: "Couldn't disconnect your club." });
