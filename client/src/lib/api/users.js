import { request } from './client.js';

export const getMe = () => request('/users/me');

export const signOut = () => request('/users/signout', { method: 'POST' });

export const requestLoginCode = (body) => request('/users/send', { method: 'POST', body });

export const login = (body) => request('/users/login', { method: 'POST', body });

export const signup = (body) => request('/users/signup', { method: 'POST', body });

export const checkClubMember = (body) => request('/users/club-member/check', { method: 'POST', body });

export const clubMemberSignup = (body) => request('/users/club-member/signup', { method: 'POST', body });

export const clubMemberLogin = (body) => request('/users/club-member/login', { method: 'POST', body });

export const getLimits = () => request('/users/limits');

export const listSessions = () => request('/users/sessions');

export const endSession = (sessionId) => request(`/users/sessions/${sessionId}`, { method: 'DELETE' });

export const endOtherSessions = () => request('/users/sessions/sign-out-others', { method: 'POST' });

export const updateUser = (fields) => request('/users/update', { method: 'PUT', body: fields });

export const answerHackatimePrompt = () => request('/users/hackatime-prompt', { method: 'POST' });
