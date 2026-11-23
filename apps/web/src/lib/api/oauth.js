import { apiUrl, request, requestData } from './client.js';

export const hackClubLoginUrl = () => apiUrl('/oauth/hackclub/login');

export const linkHackClub = () => requestData('/oauth/hackclub/link', { method: 'POST' });

export const refreshVerification = () => request('/oauth/hackclub/refresh-verification', { method: 'POST' });

export const linkHackatime = () => requestData('/oauth/hackatime/link', { method: 'POST' });

export const unlinkHackatime = () =>
  request('/oauth/hackatime/unlink', { method: 'POST', fallback: "Couldn't disconnect Hackatime." });

export const linkGithub = () => requestData('/oauth/github/link', { method: 'POST' });

export const unlinkGithub = () =>
  request('/oauth/github/unlink', { method: 'POST', fallback: "Couldn't disconnect GitHub." });

export const listGithubRepos = () => request('/oauth/github/repos');

export const githubAccess = () => request('/oauth/github/access');
