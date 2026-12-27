import {
  findUserById,
  findUserByEmail,
  findUserByHackclubId,
  findOtherUserByHackclubId,
  findOtherUserByEmail,
  updateUser,
} from '../users/users.repo.js';
import { createUser } from '../users/users.service.js';
import { placeholderUsername } from '../users/username.service.js';
import { isSignInBlocked } from '../suspensions/suspensions.repo.js';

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

  if (currentUser.suspended_at) {
    return { error: 'oauth_account_suspended' };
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

  const username = await placeholderUsername(firstName);

  const newUser = await createUser({ email, username, hackclub: { id: hackclubId, verificationStatus } });

  return { user: newUser, hasSession: false };
};

export const resolveHackclubUser = async ({
  stateRow,
  hackclubId,
  email,
  firstName,
  verificationStatus,
  loadSessionUser,
}) => {
  if (await isSignInBlocked({ email, hackclubId })) {
    return { error: 'oauth_account_suspended' };
  }
  return stateRow.mode === 'link'
    ? linkToSignedInUser({ stateRow, hackclubId, email, verificationStatus, loadSessionUser })
    : signInOrSignUp({ hackclubId, email, firstName, verificationStatus });
};
