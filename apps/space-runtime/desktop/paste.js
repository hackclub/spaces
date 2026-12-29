(() => {
  if (window.__spacesPaste) return;
  window.__spacesPaste = true;

  const MODIFIERS = [
    { flag: 'ctrlKey', code: 'ControlLeft', key: 'Control', keyCode: 17 },
    { flag: 'metaKey', code: 'MetaLeft', key: 'Meta', keyCode: 91 },
    { flag: 'shiftKey', code: 'ShiftLeft', key: 'Shift', keyCode: 16 },
  ];

  let held = false;
  let releaseLost = false;

  const send = (type, { code, key, keyCode, location = 0 }, { ctrlKey, metaKey, shiftKey, altKey }) => {
    const event = new KeyboardEvent(type, {
      code,
      key,
      keyCode,
      location,
      ctrlKey,
      metaKey,
      shiftKey,
      altKey,
      bubbles: true,
      cancelable: true,
    });
    event.__selkiesClipReplay = true;
    window.dispatchEvent(event);
  };

  const pressAndRelease = (paste) => {
    const modifiers = MODIFIERS.filter(({ flag }) => paste[flag]).map((modifier) => ({ ...modifier, location: 1 }));
    const keys = [...modifiers, { code: paste.code, key: paste.key, keyCode: 86 }];
    for (const key of keys) send('keydown', key, paste);
    for (const key of keys.reverse()) send('keyup', key, paste);
  };

  window.addEventListener(
    'keydown',
    (event) => {
      if (event.code !== 'KeyV') return;
      if (event.isTrusted) {
        held = true;
        releaseLost = false;
        return;
      }
      if (!releaseLost) return;
      releaseLost = false;
      event.preventDefault();
      event.stopImmediatePropagation();
      pressAndRelease(event);
    },
    true,
  );

  window.addEventListener(
    'keyup',
    (event) => {
      if (event.isTrusted && event.code === 'KeyV') held = false;
    },
    true,
  );

  window.addEventListener('blur', () => {
    if (held) releaseLost = true;
    held = false;
  });
})();
