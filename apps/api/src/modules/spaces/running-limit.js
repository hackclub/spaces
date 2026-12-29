import { configFor } from './catalog.js';
import { Conflict } from '../../lib/errors.js';

const isExtra = (space) => Boolean(configFor(space.type)?.oneRunsFree);

/** @param {{ type: string }[]} spaces */
const countRunning = (spaces) => {
  const extras = spaces.filter(isExtra).length;
  return extras === 1 ? spaces.length - 1 : spaces.length;
};

const fits = (spaces, maxRunning) => countRunning(spaces) <= maxRunning;

const limitText = (all, maxRunning) => {
  const extras = all.filter(isExtra);
  const label = configFor(extras[0]?.type)?.label;

  if (extras.length > 1) {
    return maxRunning === 1
      ? `You can only have one ${label} space running at a time.`
      : `With more than one ${label} space, they all count towards your limit of ${maxRunning} running spaces.`;
  }
  const limit = maxRunning === 1 ? 'one space' : `${maxRunning} spaces`;
  return `You can only have ${limit} running at a time${label ? `, not counting ${label}` : ''}.`;
};

const stopText = (canStop, maxRunning) => {
  if (canStop.length === 0) return 'Please stop your other spaces first.';
  if (canStop.length > 1) return 'Please stop one first.';
  const [only] = canStop;
  if (isExtra(only)) return `Please stop your other ${configFor(only.type).label} space first.`;
  return maxRunning === 1 ? 'Please stop your other space first.' : 'Please stop one first.';
};

/**
 * @template {{ id: number, type: string }} T
 * @param {{ active: T[], starting: { type: string }, maxRunning: number }} options
 */
export const requireRunningRoom = ({ active, starting, maxRunning }) => {
  if (maxRunning === 0) {
    throw new Conflict("You can't start spaces right now.");
  }
  if (fits([...active, starting], maxRunning)) return;

  const canStop = active.filter((space) => fits([...active.filter((other) => other !== space), starting], maxRunning));
  throw new Conflict(`${limitText([...active, starting], maxRunning)} ${stopText(canStop, maxRunning)}`, {
    code: 'running_limit',
    data: { reason: 'running_limit', can_stop: canStop.map(({ id }) => id) },
  });
};
