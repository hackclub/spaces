import crypto from 'crypto';
import {
  findUserById,
  findUserByEmail,
  findUserByUsername,
  findUserByHackclubId,
  findOtherUserByHackclubId,
  findOtherUserByEmail,
  updateUser,
} from '../users/users.repo.js';
import { createUser } from '../users/users.service.js';

const linkFields = (hackclubId, verificationStatus) => ({
  hackclub_id: hackclubId,
  hackclub_verification_status: verificationStatus,
  hackclub_linked_at: new Date(),
});

const linkUser = async (user, { hackclubId, email, verificationStatus }) => {
  const fields = linkFields(hackclubId, verificationStatus);
  if (user.email !== email && !(await findOtherUserByEmail(email, user.id))) {
    fields.email = email;
  }
  await updateUser(user.id, fields);
  return findUserById(user.id);
};

const linkToSignedInUser = async ({ stateRow, hackclubId, email, verificationStatus, loadSessionUser }) => {
  const currentUser = await findUserById(stateRow.user_id);

  if (!currentUser) {
    return { error: 'oauth_link_user_not_found' };
  }

  const sessionUser = await loadSessionUser();
  if (sessionUser && sessionUser.id !== currentUser.id) {
    return { error: 'oauth_link_user_mismatch' };
  }

  const existingWithHackclubId = await findOtherUserByHackclubId(hackclubId, currentUser.id);

  if (existingWithHackclubId) {
    return { error: 'oauth_hackclub_already_linked' };
  }

  return {
    user: await linkUser(currentUser, { hackclubId, email, verificationStatus }),
    hasSession: Boolean(sessionUser),
  };
};

const signInOrSignUp = async ({ hackclubId, email, firstName, verificationStatus }) => {
  let user = await findUserByHackclubId(hackclubId);

  if (!user) {
    user = await findUserByEmail(email);
  }

  if (user) {
    return { user: await linkUser(user, { hackclubId, email, verificationStatus }), hasSession: false };
  }

  let username = firstName.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (username.length < 3) {
    username = 'user' + crypto.randomBytes(4).toString('hex');
  }

  const existingUsername = await findUserByUsername(username);
  if (existingUsername) {
    username = username + crypto.randomBytes(4).toString('hex');
  }

  const newUser = await createUser({ email, username, hackclub: { id: hackclubId, verificationStatus } });

  return { user: newUser, hasSession: false };
};

export const resolveHackclubUser = ({ stateRow, hackclubId, email, firstName, verificationStatus, loadSessionUser }) =>
  stateRow.mode === 'link'
    ? linkToSignedInUser({ stateRow, hackclubId, email, verificationStatus, loadSessionUser })
    : signInOrSignUp({ hackclubId, email, firstName, verificationStatus });
