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

/** @param {string} username */
export const checkUsername = (username) => unwrap(api.POST('/users/username/check', { body: { username } }));

/** @param {string} code */
export const checkEventCode = (code) => unwrap(api.POST('/users/event', { body: { code } }));

/** @param {BodyOf<'/users/event/join', 'post'>} body */
export const joinEvent = (body) => unwrap(api.POST('/users/event/join', { body }));

/** @param {string} code */
export const addEventCode = (code) => unwrap(api.POST('/users/me/event', { body: { code } }));

/** @param {string} token */
export const claimAccount = (token) => unwrap(api.POST('/users/claim', { body: { token } }));

export const sendEmailCode = () => unwrap(api.POST('/users/me/email/send'));

/** @param {string} verificationCode */
export const verifyEmail = (verificationCode) =>
  unwrap(api.POST('/users/me/email/verify', { body: { verificationCode } }));

/** @param {string} email */
export const changeEmail = (email) => unwrap(api.PATCH('/users/me/email', { body: { email } }));

export const getLimits = () => unwrap(api.GET('/users/limits'));

export const listSessions = () => unwrap(api.GET('/users/sessions'));

/** @param {number} sessionId */
export const endSession = (sessionId) =>
  unwrap(api.DELETE('/users/sessions/{id}', { params: { path: { id: sessionId } } }));

export const endOtherSessions = () => unwrap(api.POST('/users/sessions/sign-out-others'));

/** @param {BodyOf<'/users/me', 'patch'>} fields */
export const updateUser = (fields) => unwrap(api.PATCH('/users/me', { body: fields }));

export const answerHackatimePrompt = () => unwrap(api.POST('/users/hackatime-prompt'));
