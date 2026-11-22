import { writable } from 'svelte/store';

export const confirmRequest = writable(null);

export function confirmAction({
  title,
  subtitle = '',
  message = '',
  warning = '',
  confirmLabel = 'Confirm',
  busyLabel = '',
  icon = 'warning',
  action = null
}) {
  return new Promise((resolve) => {
    confirmRequest.update((current) => {
      current?.resolve(false);
      return { title, subtitle, message, warning, confirmLabel, busyLabel, icon, action, resolve };
    });
  });
}

export async function requestOrThrow(url, options = {}, fallback = 'Something went wrong. Try again in a moment.') {
  let response;
  try {
    response = await fetch(url, { credentials: 'include', ...options });
  } catch (err) {
    throw new Error('Network error. Please try again.');
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.success === false) throw new Error(data.message || data.error || fallback);
  return data;
}
