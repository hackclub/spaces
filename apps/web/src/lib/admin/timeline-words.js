const MINUTE = 60 * 1000;

const STOPPED = {
  user: 'They stopped it',
  admin: 'Stopped by staff',
  suspended: 'Stopped when they were suspended',
  access_ended: 'Stopped when their access ended',
  locked: 'Stopped by a lock',
  idle: 'Stopped because nobody was using it',
  'no-report': "Stopped because it wasn't responding",
  'time-limit': 'Stopped at the time limit',
  'timed-out': 'Stopped by itself',
  'start-failed': "It didn't start",
  deleted: 'Stopped when it was deleted',
  restarted: 'Stopped when it was started again',
};

/** @param {string | null | undefined} reason */
export const stopText = (reason) => (reason ? (STOPPED[reason] ?? reason) : '');

/** @param {number} ms */
export const formatDuration = (ms) => {
  const minutes = Math.round(ms / MINUTE);
  if (minutes < 1) return 'less than a minute';
  const hours = Math.floor(minutes / 60);
  return [hours && `${hours} h`, minutes % 60 && `${minutes % 60} min`].filter(Boolean).join(' ');
};

const dayOf = (value) => {
  const date = new Date(value);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
};

/**
 * @template {{ at: string }} T
 * @param {T[]} entries
 */
export const byDay = (entries) => {
  /** @type {{ day: number, entries: T[] }[]} */
  const days = [];
  for (const entry of entries) {
    const day = dayOf(entry.at);
    const last = days[days.length - 1];
    if (last?.day === day) last.entries.push(entry);
    else days.push({ day, entries: [entry] });
  }
  return days;
};
