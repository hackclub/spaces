import { api, unwrap } from './client.js';

export const getMyClub = () => unwrap(api.GET('/clubs/me'));

export const getMyClubShips = () => unwrap(api.GET('/clubs/me/ships'));

export const refreshClub = () => unwrap(api.POST('/clubs/refresh'), "Couldn't check your club.");
