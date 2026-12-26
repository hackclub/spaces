import {
  ACCOUNT_IP,
  ACCOUNT_WINDOW_MS,
  SEND_CODE_EVENTS,
  SEND_CODE_IP,
  SEND_CODE_TOTAL,
  ipKey,
  limiter,
  requesterKey,
} from '../../lib/http/rate-limit.js';
import { findActiveEvent, normalizeEventCode } from './events.service.js';

const HOUR_MS = 60 * 60 * 1000;

const activeEvent = (req, field) => findActiveEvent(req.body?.[field]).catch(() => null);

export const eventAllowance = (event) => (event.maxPeople ? Math.max(30, event.maxPeople * 3) : 300);

export const networkAllowance = (event) => Math.max(25, Math.ceil((eventAllowance(event) * 2) / 3));

const duringEvent = (name, field, allowance, key) =>
  limiter({
    name,
    windowMs: HOUR_MS,
    max: async (req) => {
      const event = await activeEvent(req, field);
      return event ? allowance(event) : 1;
    },
    key,
    skip: async (req) => !(await activeEvent(req, field)),
    message: 'A lot of people are joining this event right now. Please try again in a few minutes.',
  });

const perEvent = (name, field) => {
  const eventKey = (req) => `event:${normalizeEventCode(req.body?.[field])}`;
  return [
    duringEvent(`${name}-ip`, field, networkAllowance, (req) => `${eventKey(req)}:${ipKey(req)}`),
    duringEvent(name, field, eventAllowance, eventKey),
  ];
};

const outsideEvents = (options, field) =>
  limiter({ ...options, skip: async (req) => Boolean(await activeEvent(req, field)) });

export const eventCodeGuessLimiter = limiter({
  name: 'event-code-ip',
  windowMs: ACCOUNT_WINDOW_MS,
  max: 20,
  skip: async (req) => Boolean(await activeEvent(req, 'code')),
  message: 'Too many wrong event codes from your network. Please try again in 15 minutes.',
});

export const eventAddLimiter = limiter({
  name: 'event-add',
  windowMs: ACCOUNT_WINDOW_MS,
  max: 5,
  key: requesterKey,
  message: 'Too many tries. Please try again in 15 minutes.',
});

export const eventCheckLimiter = perEvent('event-check', 'code');
export const eventSendLimiter = [
  ...perEvent('event-send', 'event'),
  limiter({
    ...SEND_CODE_TOTAL,
    name: 'send-code-events',
    max: SEND_CODE_EVENTS,
    skip: async (req) => !(await activeEvent(req, 'event')),
  }),
];
export const eventJoinLimiter = perEvent('event-join', 'code');
export const sendCodeIpLimiterOutsideEvents = outsideEvents(SEND_CODE_IP, 'event');
export const accountIpLimiterOutsideEvents = outsideEvents(ACCOUNT_IP, 'code');
