import crypto from 'crypto';
import {
  findUserById,
  findUserByEmail,
  findUserByUsername,
  findUserByHackclubId,
  findOtherUserByHackclubId,
  findOtherUserByEmail,
  insertUser,
  updateUser
} from '../users/users.repo.js';

const linkFields = (hackclubId, verificationStatus) => ({
  hackclub_id: hackclubId,
  hackclub_verification_status: verificationStatus,
  hackclub_linked_at: new Date()
});

const linkToSignedInUser = async ({ stateRow, hackclubId, verificationStatus, loadSessionUser }) => {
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

  await updateUser(currentUser.id, linkFields(hackclubId, verificationStatus));

  return { user: await findUserById(currentUser.id), hasSession: Boolean(sessionUser) };
};

const signInOrSignUp = async ({ hackclubId, email, firstName, verificationStatus }) => {
  let user = await findUserByHackclubId(hackclubId);

  if (!user) {
    user = await findUserByEmail(email);
  }

  if (user) {
    await updateUser(user.id, linkFields(hackclubId, verificationStatus));
    return { user: await findUserById(user.id), hasSession: false };
  }

  let username = firstName.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (username.length < 3) {
    username = 'user' + crypto.randomBytes(4).toString('hex');
  }

  const existingUsername = await findUserByUsername(username);
  if (existingUsername) {
    username = username + crypto.randomBytes(4).toString('hex');
  }

  const [newUser] = await insertUser({
    email,
    username,
    max_spaces: 3,
    is_admin: false,
    ...linkFields(hackclubId, verificationStatus)
  });

  return { user: newUser, hasSession: false };
};

export const resolveHackclubUser = async ({ stateRow, hackclubId, email, firstName, verificationStatus, loadSessionUser }) => {
  const result = stateRow.mode === 'link'
    ? await linkToSignedInUser({ stateRow, hackclubId, verificationStatus, loadSessionUser })
    : await signInOrSignUp({ hackclubId, email, firstName, verificationStatus });

  if (result.error) return result;

  const { user } = result;
  if (user.email !== email) {
    const emailTaken = await findOtherUserByEmail(email, user.id);
    if (!emailTaken) {
      await updateUser(user.id, { email });
      user.email = email;
    }
  }

  return result;
};
