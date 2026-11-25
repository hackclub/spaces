import { api, apiUrl, flatten, unwrap } from './client.js';

export const hackClubLoginUrl = () => apiUrl('/oauth/hackclub/login');

export const linkHackClub = () => flatten(unwrap(api.POST('/oauth/hackclub/link')));

export const refreshVerification = () => unwrap(api.POST('/oauth/hackclub/refresh-verification'));

export const linkHackatime = () => flatten(unwrap(api.POST('/oauth/hackatime/link')));

export const unlinkHackatime = () => unwrap(api.POST('/oauth/hackatime/unlink'), "Couldn't disconnect Hackatime.");

export const linkGithub = () => flatten(unwrap(api.POST('/oauth/github/link')));

export const unlinkGithub = () => unwrap(api.POST('/oauth/github/unlink'), "Couldn't disconnect GitHub.");

export const listGithubRepos = () => unwrap(api.GET('/oauth/github/repos'));
