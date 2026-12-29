const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

export const IDLE_LIMIT_MS = 30 * MINUTE;
export const NO_REPORT_LIMIT_MS = IDLE_LIMIT_MS + 15 * MINUTE;
export const MAX_RUN_MS = 8 * HOUR;

// The auto-stop job stops a space at MAX_RUN_MS. The sandbox's own timeout
// sits a little later, as a backstop in case the job misses a run.
export const SESSION_TIMEOUT_MS = MAX_RUN_MS + 15 * MINUTE;

export const ACTIVITY_FILE = '/tmp/spaces-activity.json';
export const MOVE_LIMIT_MS = 2 * MINUTE;
export const BOOT_LIMIT_MS = 220 * 1000;
export const CLEAN_UP_LIMIT_MS = 45 * 1000;
export const TEMPLATE_BUILD_LIMIT_MS = 270 * 1000;
export const TEMPLATE_CALL_LIMIT_MS = TEMPLATE_BUILD_LIMIT_MS + 20 * 1000;
