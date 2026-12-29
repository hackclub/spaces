import { beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SCRIPT = fs.readFileSync(new URL('../../space-runtime/desktop/paste.js', import.meta.url), 'utf8');

class KeyboardEvent extends Event {
  constructor(type, init = {}) {
    super(type, { bubbles: init.bubbles, cancelable: init.cancelable });
    for (const name of ['code', 'key', 'location', 'ctrlKey', 'metaKey', 'shiftKey', 'altKey', 'repeat']) {
      this[name] = init[name];
    }
  }
}

describe('pasting into a desktop space', () => {
  /** @type {any} */
  let page;
  let sent;

  const press = (type, init) => {
    const event = new KeyboardEvent(type, { cancelable: true, ...init });
    Object.defineProperty(event, 'isTrusted', { value: true });
    page.dispatchEvent(event);
    return event;
  };
  const sendLater = (event) => {
    const replayed = /** @type {any} */ (new KeyboardEvent(event.type, event));
    replayed.__selkiesClipReplay = true;
    page.dispatchEvent(replayed);
  };
  const letters = () => sent.map(({ type, code }) => `${type === 'keydown' ? '+' : '-'}${code}`);

  beforeEach(() => {
    page = new EventTarget();
    page.window = page;
    page.KeyboardEvent = KeyboardEvent;
    vm.runInNewContext(SCRIPT, page);
    sent = [];
    for (const type of ['keydown', 'keyup']) page.addEventListener(type, (event) => sent.push(event));
  });

  test('a paste answered after the browser popup took the keyboard is pressed and let go', () => {
    const held = press('keydown', { code: 'KeyV', key: 'v', ctrlKey: true });
    page.dispatchEvent(new Event('blur'));
    sent = [];

    sendLater(held);

    assert.deepEqual(letters(), ['+ControlLeft', '+KeyV', '-KeyV', '-ControlLeft']);
    assert.ok(sent.every((event) => event.__selkiesClipReplay));
  });

  test('it keeps Shift and the Mac Command key', () => {
    const held = press('keydown', { code: 'KeyV', key: 'V', metaKey: true, shiftKey: true });
    page.dispatchEvent(new Event('blur'));
    sent = [];

    sendLater(held);

    assert.deepEqual(letters(), ['+MetaLeft', '+ShiftLeft', '+KeyV', '-KeyV', '-ShiftLeft', '-MetaLeft']);
    assert.equal(sent.find(({ code }) => code === 'KeyV').key, 'V');
  });

  test('a paste that never lost the keyboard is left alone', () => {
    const held = press('keydown', { code: 'KeyV', key: 'v', ctrlKey: true });
    const letGo = press('keyup', { code: 'KeyV', key: 'v', ctrlKey: true });
    page.dispatchEvent(new Event('blur'));
    sent = [];

    sendLater(held);
    sendLater(letGo);

    assert.deepEqual(letters(), ['+KeyV', '-KeyV']);
  });

  test('the next paste after a lost one is left alone', () => {
    press('keydown', { code: 'KeyV', key: 'v', ctrlKey: true });
    page.dispatchEvent(new Event('blur'));
    const next = press('keydown', { code: 'KeyV', key: 'v', ctrlKey: true });
    sent = [];

    sendLater(next);

    assert.deepEqual(letters(), ['+KeyV']);
  });

  test('other keys are left alone', () => {
    press('keydown', { code: 'KeyV', key: 'v', ctrlKey: true });
    page.dispatchEvent(new Event('blur'));
    sent = [];

    sendLater(new KeyboardEvent('keydown', { code: 'KeyC', key: 'c', ctrlKey: true }));

    assert.deepEqual(letters(), ['+KeyC']);
  });
});
