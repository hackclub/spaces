import { z } from 'zod';
import {
  EMAIL_MAX_LENGTH,
  EMAIL_REGEX,
  USERNAME_REGEX,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
  validateExtensionList,
} from './validation.js';

const messages = (missing, invalid = missing) => ({
  error: (issue) => (issue.input === undefined || issue.input === null ? missing : invalid),
});

export const emailField = (missing = 'Email is required', invalid = 'Invalid email format') =>
  z
    .string(messages(missing, invalid))
    .trim()
    .toLowerCase()
    .min(1, missing)
    .max(EMAIL_MAX_LENGTH, invalid)
    .regex(EMAIL_REGEX, invalid);

export const email = emailField();

export const USERNAME_MESSAGE =
  'Username must be 3-30 characters and contain only letters, numbers, underscores, and hyphens';

export const username = z
  .string(messages('Username is required', USERNAME_MESSAGE))
  .trim()
  .min(1, 'Username is required')
  .regex(USERNAME_REGEX, USERNAME_MESSAGE);

export const newPassword = z
  .string(messages('Password is required'))
  .min(1, 'Password is required')
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(PASSWORD_MAX_LENGTH, `Password must be ${PASSWORD_MAX_LENGTH} characters or less`);

export const password = z
  .string(messages('Password is required'))
  .min(1, 'Password is required')
  .max(1024, 'Invalid email or password');

const INVALID_CODE = 'Invalid or expired verification code';

export const verificationCode = z
  .union([z.string(), z.number()], messages('Verification code is required', INVALID_CODE))
  .transform((value) => String(value).trim())
  .pipe(
    z
      .string()
      .min(1, 'Verification code is required')
      .regex(/^\d{6}$/, INVALID_CODE),
  );

export const hackatimeKey = z
  .string('Hackatime API keys only use letters, numbers, dashes and underscores')
  .trim()
  .max(200, 'That Hackatime API key is too long')
  .regex(/^[a-zA-Z0-9_-]*$/, 'Hackatime API keys only use letters, numbers, dashes and underscores')
  .transform((value) => value || null);

export const extensionList = z
  .union([z.string(), z.null()], 'Extensions must be a list of IDs')
  .transform((value, ctx) => {
    const result = validateExtensionList(value);
    if (!result.valid) {
      ctx.addIssue({ code: 'custom', message: result.message });
      return z.NEVER;
    }
    return result.normalized;
  });

export const id = (message = 'Invalid ID') =>
  z.coerce.number(message).int(message).positive(message).max(2147483647, message);

export const integerId = (message) => z.number(message).int(message).positive(message);

export const flag = (message) => z.boolean(message);

export const reason = z.string('Give a reason').trim().max(1000, 'Keep the reason under 1000 characters');

export const noteText = z
  .string('Write a note first')
  .transform((value) => value.replaceAll('\u0000', '').trim())
  .pipe(z.string().min(1, 'Write a note first').max(2000, 'Keep the note under 2000 characters'));

export { z };

export const eventHold = z.string().trim().max(128).nullish();

export const eventCode = z
  .string('Enter the event code')
  .trim()
  .min(1, 'Enter the event code')
  .max(64, "That event code isn't right");
