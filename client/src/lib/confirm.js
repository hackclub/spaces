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
