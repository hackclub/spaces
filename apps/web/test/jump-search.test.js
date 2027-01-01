import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { JumpSearch, SEARCH_WAIT_MS } from '../src/lib/admin/jump-search.svelte.js';

const person = (id) => ({ kind: 'person', user: { id } });
const space = (id) => ({ kind: 'space', space: { id } });

const setUp = () => {
  const asked = [];
  const chosen = [];
  const find = vi.fn((text) => new Promise((resolve, reject) => asked.push({ text, resolve, reject })));
  const jump = new JumpSearch(find, (result) => chosen.push(result));
  const answer = async (index, results) => {
    asked[index].resolve(results);
    await vi.advanceTimersByTimeAsync(0);
  };
  const fail = async (index, message) => {
    asked[index].reject(new Error(message));
    await vi.advanceTimersByTimeAsync(0);
  };
  const type = async (text) => {
    jump.type(text);
    await vi.advanceTimersByTimeAsync(SEARCH_WAIT_MS);
  };
  return { jump, asked, chosen, answer, fail, type };
};

describe('JumpSearch', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  test('asks once typing stops, and never for blank text', async () => {
    const { jump, asked, type } = setUp();
    jump.type('f');
    jump.type('fe');
    await type('fern ');
    expect(asked.map(({ text }) => text)).toEqual(['fern']);
    await type('   ');
    expect(asked).toHaveLength(1);
    expect(jump.open).toBe(false);
  });

  test('an answer for older text that arrives late is ignored', async () => {
    const { jump, type, answer } = setUp();
    await type('fe');
    await type('fern');
    await answer(1, [person(1)]);
    await answer(0, [person(2), person(3)]);
    expect(jump.results).toEqual([person(1)]);
  });

  test('an answer that arrives after the text was cleared or the field was left opens nothing', async () => {
    const { jump, type, answer } = setUp();
    await type('fern');
    jump.type('');
    await answer(0, [person(1)]);
    expect([jump.open, jump.results]).toEqual([false, []]);

    await type('fern');
    jump.leave();
    await answer(1, [person(1)]);
    expect(jump.open).toBe(false);
  });

  test('the arrows go through the results and around the ends', async () => {
    const { jump, chosen, type, answer } = setUp();
    await type('1');
    await answer(0, [person(1), space(1), space(2)]);
    expect([jump.open, jump.active]).toEqual([true, -1]);
    jump.move(-1);
    expect(jump.active).toBe(2);
    jump.move(1);
    expect(jump.active).toBe(0);
    jump.move(1);
    jump.enter();
    expect(chosen).toEqual([space(1)]);
    expect([jump.text, jump.open, jump.results]).toEqual(['', false, []]);
  });

  test('typing more drops the picked result, and one picked while waiting stays picked', async () => {
    const { jump, chosen, type, answer } = setUp();
    await type('1');
    await answer(0, [person(1), space(1), space(2)]);
    jump.move(1);
    await type('12');
    expect(jump.active).toBe(-1);
    jump.move(1);
    jump.move(1);
    await answer(1, [space(1), person(1)]);
    expect(jump.active).toBe(0);
    await type('123');
    jump.move(1);
    await answer(2, [person(1)]);
    expect(jump.active).toBe(-1);
    expect(chosen).toEqual([]);
  });

  test('Enter without a choice opens the top result, also when the answer is still on its way', async () => {
    const { jump, asked, chosen, type, answer } = setUp();
    await type('fern');
    await answer(0, [person(1), space(1)]);
    jump.enter();
    expect(chosen).toEqual([person(1)]);

    jump.type('robot');
    jump.enter();
    jump.enter();
    await vi.advanceTimersByTimeAsync(SEARCH_WAIT_MS);
    expect(asked).toHaveLength(2);
    await answer(1, [space(7)]);
    expect(chosen).toEqual([person(1), space(7)]);
  });

  test('Enter never opens a result of the text before', async () => {
    const { jump, chosen, type, answer } = setUp();
    await type('fern');
    await answer(0, [person(1)]);
    jump.move(1);
    jump.type('fernando');
    jump.enter();
    expect(chosen).toEqual([]);
    await answer(1, [person(2)]);
    expect(chosen).toEqual([person(2)]);
  });

  test('finding nothing only becomes an error when Enter is pressed, and typing clears it', async () => {
    const { jump, chosen, type, answer } = setUp();
    await type('nobody');
    await answer(0, []);
    expect([jump.open, jump.error]).toEqual([false, '']);
    jump.enter();
    expect(jump.error).toBe('Nothing found.');
    expect(chosen).toEqual([]);
    jump.type('nobod');
    expect(jump.error).toBe('');
  });

  test('a search that fails only says so after Enter, which tries again', async () => {
    const { jump, asked, chosen, type, answer, fail } = setUp();
    await type('fern');
    await fail(0, 'The network is down.');
    expect(jump.error).toBe('');
    jump.enter();
    expect(asked).toHaveLength(2);
    await fail(1, 'The network is down.');
    expect(jump.error).toBe('The network is down.');
    jump.enter();
    await answer(2, [person(1)]);
    expect(chosen).toEqual([person(1)]);
  });

  test('Escape closes the list first and then clears the text, and an arrow opens the list again', async () => {
    const { jump, type, answer } = setUp();
    await type('fern');
    await answer(0, [person(1)]);
    jump.escape();
    expect([jump.open, jump.text]).toEqual([false, 'fern']);
    jump.move(1);
    expect([jump.open, jump.active]).toEqual([true, 0]);
    jump.escape();
    jump.escape();
    expect(jump.text).toBe('');
  });
});
