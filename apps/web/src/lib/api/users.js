import { api, unwrap } from './client.js';

/**
 * @template {keyof import('./client.js').paths} P
 * @template {keyof import('./client.js').paths[P]} M
 * @typedef {import('./client.js').BodyOf<P, M>} BodyOf
 */

export const getMe = () => unwrap(api.GET('/users/me'));

export const signOut = () => unwrap(api.POST('/users/signout'));

/** @param {BodyOf<'/users/send', 'post'>} body */
export const requestLoginCode = (body) => unwrap(api.POST('/users/send', { body }));

/** @param {BodyOf<'/users/login', 'post'>} body */
export const login = (body) => unwrap(api.POST('/users/login', { body }));

/** @param {BodyOf<'/users/signup', 'post'>} body */
export const signup = (body) => unwrap(api.POST('/users/signup', { body }));

/** @param {BodyOf<'/users/club-member/check', 'post'>} body */
export const checkClubMember = (body) => unwrap(api.POST('/users/club-member/check', { body }));

/** @param {BodyOf<'/users/club-member/signup', 'post'>} body */
export const clubMemberSignup = (body) => unwrap(api.POST('/users/club-member/signup', { body }));

/** @param {BodyOf<'/users/club-member/login', 'post'>} body */
export const clubMemberLogin = (body) => unwrap(api.POST('/users/club-member/login', { body }));

export const getLimits = () => unwrap(api.GET('/users/limits'));

export const listSessions = () => unwrap(api.GET('/users/sessions'));

/** @param {number} sessionId */
export const endSession = (sessionId) =>
  unwrap(api.DELETE('/users/sessions/{id}', { params: { path: { id: sessionId } } }));

export const endOtherSessions = () => unwrap(api.POST('/users/sessions/sign-out-others'));

/** @param {BodyOf<'/users/me', 'patch'>} fields */
export const updateUser = (fields) => unwrap(api.PATCH('/users/me', { body: fields }));

export const answerHackatimePrompt = () => unwrap(api.POST('/users/hackatime-prompt'));
