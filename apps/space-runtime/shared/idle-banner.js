(() => {
  if (window.__spacesIdle) return;
  window.__spacesIdle = true;

  const REPORT_EVERY_MS = 60 * 1000;
  const CHECK_EVERY_MS = 30 * 1000;
  const IDLE_WARNING_MS = 5 * 60 * 1000;
  const LIMIT_WARNING_MS = 15 * 60 * 1000;
  const LIMIT_REMINDER_MS = 5 * 60 * 1000;
  const INPUT_EVENTS = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchstart'];

  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; position: fixed; top: 32px; left: 50%; transform: translateX(-50%); z-index: 2147483001;
      width: max-content; max-width: calc(100vw - 24px); }
    .banner { display: none; align-items: center; gap: 12px; padding: 10px 12px 10px 16px; border-radius: 10px;
      background: #1f1f27; color: #fff; box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35);
      font: 500 14px/1.4 system-ui, -apple-system, "Segoe UI", sans-serif; }
    .banner.shown { display: flex; }
    .text { max-width: 52ch; }
    button { flex: none; border: 0; border-radius: 6px; padding: 7px 12px; background: #ec3750; color: #fff;
      font: 600 13px/1 system-ui, -apple-system, "Segoe UI", sans-serif; cursor: pointer; }
    button.quiet { background: transparent; color: #c9cdd6; }
    button:focus-visible { outline: 2px solid #8ab4ff; outline-offset: 2px; }
  `;
  const banner = document.createElement('div');
  banner.className = 'banner';
  banner.setAttribute('role', 'status');
  banner.setAttribute('aria-live', 'polite');
  const text = document.createElement('span');
  text.className = 'text';
  const button = document.createElement('button');
  button.type = 'button';
  banner.append(text, button);
  root.append(style, banner);

  let status = null;
  let offset = 0;
  let lastReport = 0;
  let limitDismissedAt = null;
  let updateDismissed = false;

  const serverNow = () => Date.now() + offset;
  const minutes = (ms) => {
    const count = Math.max(1, Math.ceil(ms / 60000));
    return `${count} minute${count === 1 ? '' : 's'}`;
  };
  const hours = (ms) => {
    if (ms < 3600000) return minutes(ms);
    const count = Math.round(ms / 3600000);
    return `${count} hour${count === 1 ? '' : 's'}`;
  };

  const report = (force) => {
    if (!force && Date.now() - lastReport < REPORT_EVERY_MS) return;
    lastReport = Date.now();
    fetch('/__spaces/activity', { method: 'POST', cache: 'no-store', keepalive: true }).catch(() => {});
    if (status) {
      status.idleStopAt = Math.max(status.idleStopAt, serverNow() + status.idleLimitMs);
      render();
    }
  };

  const render = () => {
    if (!status) {
      banner.classList.remove('shown');
      return;
    }
    const toIdleStop = status.idleStopAt - serverNow();
    const toLimit = status.limitStopAt - serverNow();
    const limitDismissed =
      limitDismissedAt !== null && (limitDismissedAt <= LIMIT_REMINDER_MS || toLimit > LIMIT_REMINDER_MS);

    if (toLimit <= LIMIT_WARNING_MS && toLimit <= toIdleStop && !limitDismissed) {
      text.textContent =
        toLimit > 0
          ? `This space stops in ${minutes(toLimit)}, since spaces run for ${hours(status.maxRunMs)} at most. Save your work, then start it again from your dashboard.`
          : `This space is stopping, since spaces run for ${hours(status.maxRunMs)} at most. Start it again from your dashboard.`;
      button.textContent = 'OK';
      button.className = 'quiet';
      button.dataset.action = 'dismiss';
      banner.classList.add('shown');
      return;
    }

    if (toIdleStop <= IDLE_WARNING_MS) {
      text.textContent =
        toIdleStop > 0
          ? `Nothing has happened in this space for a while, so it stops in ${minutes(toIdleStop)}.`
          : 'Nothing has happened in this space for a while, so it is stopping.';
      button.textContent = 'Keep it running';
      button.className = '';
      button.dataset.action = 'keep';
      banner.classList.add('shown');
      return;
    }

    if (status.updateReady && !updateDismissed) {
      text.textContent =
        'An update for this app is ready. Restart the space from your dashboard when it suits you to start using it.';
      button.textContent = 'OK';
      button.className = 'quiet';
      button.dataset.action = 'dismiss-update';
      banner.classList.add('shown');
      return;
    }

    banner.classList.remove('shown');
  };

  const check = async () => {
    try {
      const response = await fetch('/__spaces/status', { cache: 'no-store' });
      if (!response.ok) return;
      status = await response.json();
      offset = status.now - Date.now();
    } catch {
      return;
    }
    render();
  };

  button.addEventListener('click', () => {
    if (button.dataset.action === 'dismiss-update') {
      updateDismissed = true;
      render();
      return;
    }
    if (button.dataset.action === 'dismiss') {
      limitDismissedAt = status ? status.limitStopAt - serverNow() : 0;
      render();
      return;
    }
    report(true);
  });

  const onInput = () => {
    if (document.visibilityState === 'visible') report(false);
  };
  for (const type of INPUT_EVENTS) window.addEventListener(type, onInput, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') check();
  });

  const mount = () => document.body.append(host);
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true });
  check();
  setInterval(check, CHECK_EVERY_MS);
  setInterval(render, 15 * 1000);
})();
