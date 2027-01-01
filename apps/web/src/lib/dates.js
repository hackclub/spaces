/** @type {Intl.DateTimeFormatOptions} */
const DATE = { month: 'short', day: 'numeric', year: 'numeric' };
/** @type {Intl.DateTimeFormatOptions} */
const TIME = { hour: 'numeric', minute: '2-digit' };

const plural = (count, unit) => `${count} ${unit}${count === 1 ? '' : 's'} ago`;
const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

export function timeAgo(value, now = Date.now()) {
  if (!value) return '';
  const then = new Date(value);
  const at = new Date(now);
  const minutes = Math.floor((at.getTime() - then.getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return plural(minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return plural(hours, 'hour');
  const days = Math.round((startOfDay(at) - startOfDay(then)) / 86400000);
  if (days <= 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 14) return 'last week';
  const months =
    (at.getFullYear() - then.getFullYear()) * 12 +
    at.getMonth() -
    then.getMonth() -
    (at.getDate() < then.getDate() ? 1 : 0);
  if (months < 1) return plural(Math.min(Math.floor(days / 7), 4), 'week');
  if (months === 1) return 'last month';
  if (months < 12) return `${months} months ago`;
  const years = Math.floor(months / 12);
  return years === 1 ? 'last year' : `${years} years ago`;
}

export const formatDate = (value, empty = '—') => (value ? new Date(value).toLocaleDateString(undefined, DATE) : empty);

export const formatDateTime = (value, empty = '—') =>
  value ? new Date(value).toLocaleString(undefined, { ...DATE, ...TIME }) : empty;

export const formatTime = (value) => new Date(value).toLocaleTimeString(undefined, TIME);

export const formatDay = (value) =>
  new Date(value).toLocaleDateString(undefined, { ...DATE, weekday: 'long', month: 'long' });

export const formatFullDate = (value) =>
  new Date(value).toLocaleString(undefined, {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    ...TIME,
  });

export const formatShortDay = (day) =>
  new Date(`${day}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
