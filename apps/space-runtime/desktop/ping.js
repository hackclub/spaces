(() => {
  if (window.__spacesPing) return;
  window.__spacesPing = true;

  const COMPACT_KEY = 'spaces-ping-compact';
  const UPLOADED_KEY = 'spaces-upload-used';
  const host = document.createElement('div');
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = `
    :host { all: initial; position: fixed; top: 3px; left: calc(50% + min(22.5vw, 325px)); z-index: 2147483000; display: flex; gap: 4px; }
    button { display: flex; align-items: center; gap: 6px; height: 20px; padding: 0 8px; border: 0; border-radius: 10px;
      background: rgba(17, 17, 23, 0.72); color: #fff; font: 600 12px/1 system-ui, sans-serif;
      font-variant-numeric: tabular-nums; cursor: pointer; opacity: 0.85; }
    button:hover, button:focus-visible { opacity: 1; }
    button:focus-visible { outline: 2px solid #8ab4ff; outline-offset: 1px; }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: #8a8a99; }
    .good .dot { background: #33d17a; }
    .ok .dot { background: #f5c211; }
    .bad .dot { background: #ff5a5f; }
    .compact { padding: 0 6px; }
    .compact .ms { display: none; }
    [hidden] { display: none; }
    svg { width: 12px; height: 12px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round;
      stroke-linejoin: round; }
  `;
  const button = document.createElement('button');
  button.type = 'button';
  const dot = document.createElement('span');
  dot.className = 'dot';
  const text = document.createElement('span');
  text.className = 'ms';
  text.textContent = '…';
  button.append(dot, text);

  const upload = document.createElement('button');
  upload.type = 'button';
  upload.hidden = true;
  upload.title = 'Upload files to this space';
  upload.setAttribute('aria-label', upload.title);
  upload.innerHTML =
    '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 11V2M4.5 5.5 8 2l3.5 3.5M2 11v3h12v-3"/></svg><span class="ms">Upload</span>';
  root.append(style, button, upload);

  const samples = [];
  let compact = localStorage.getItem(COMPACT_KEY) === '1';
  let uploaded = localStorage.getItem(UPLOADED_KEY) === '1';
  let latest;
  const narrow = window.matchMedia('(max-width: 1239px)');

  const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
  };

  const render = () => {
    const quality = latest == null ? 'bad' : latest < 175 ? 'good' : latest < 300 ? 'ok' : 'bad';
    const reading = latest == null ? 'Connection lost' : `Ping ${Math.round(latest)} ms`;
    button.className = `${quality}${compact || narrow.matches ? ' compact' : ''}`;
    text.textContent = latest == null ? 'Offline' : `${Math.round(latest)} ms`;
    button.title = narrow.matches ? reading : `${reading}. Click to ${compact ? 'show' : 'hide'} the number.`;
    button.setAttribute('aria-label', button.title);
    const input = document.getElementById('globalFileInput');
    upload.hidden = !input || input.disabled;
    upload.className = compact || uploaded || narrow.matches ? 'compact' : '';
  };

  const measure = async () => {
    if (document.hidden) return;
    const started = performance.now();
    try {
      const report = latest == null ? '' : `&ms=${Math.round(latest)}`;
      const response = await fetch(`/__spaces/ping?t=${Date.now()}${report}`, { cache: 'no-store' });
      if (!response.ok) throw new Error(String(response.status));
      samples.push(performance.now() - started);
      if (samples.length > 5) samples.shift();
      latest = median(samples);
    } catch {
      samples.length = 0;
      latest = null;
    }
    render();
  };

  button.addEventListener('click', (event) => {
    if (narrow.matches) return;
    compact = !compact;
    localStorage.setItem(COMPACT_KEY, compact ? '1' : '0');
    render();
    if (event.detail > 0) button.blur();
  });

  upload.addEventListener('click', (event) => {
    uploaded = true;
    localStorage.setItem(UPLOADED_KEY, '1');
    window.dispatchEvent(new CustomEvent('requestFileUpload'));
    render();
    if (event.detail > 0) upload.blur();
  });

  narrow.addEventListener('change', render);

  const mount = () => document.body.append(host);
  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true });
  render();
  measure();
  setInterval(measure, 2000);
})();
