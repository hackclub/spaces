import { api, unwrap } from './client.js';

export const getMyClub = () => unwrap(api.GET('/clubs/me'));

export const getMyClubShips = () => unwrap(api.GET('/clubs/me/ships'));

export const linkClub = () => unwrap(api.POST('/clubs/link'));

export const unlinkClub = () => unwrap(api.POST('/clubs/unlink'), "Couldn't disconnect your club.");
