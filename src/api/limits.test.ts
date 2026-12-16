import { describe, expect, it } from 'vitest';
import { limitLists, limitResult } from './limits.js';

describe('limitResult', () => {
  it('returns the value as text when there are no limits', () => {
    expect(limitResult(undefined, { a: 1 })).toEqual({ text: '{"a":1}', truncated: false });
    expect(limitResult(undefined, 'plain')).toEqual({ text: 'plain', truncated: false });
  });

  it('cuts long strings, long lists and the item count anywhere in the result', () => {
    const result = limitResult({ maxTextChars: 3, maxListValues: 2, maxItems: 1 }, [
      { title: 'abcdef', tags: ['a', 'b', 'c'] },
      { title: 'second' },
    ]);

    expect(JSON.parse(result.text)).toEqual([{ title: 'abc', tags: ['a', 'b'] }]);
    expect(result.truncated).toBe(true);
  });

  it('cuts the whole text to maxResultChars', () => {
    expect(limitResult({ maxResultChars: 4 }, 'abcdefgh')).toEqual({ text: 'abcd', truncated: true });
  });

  it('reports nothing cut when the result fits', () => {
    expect(limitResult({ maxTextChars: 10, maxResultChars: 100 }, ['short'])).toEqual({
      text: '["short"]',
      truncated: false,
    });
  });
});

describe('limitLists', () => {
  const rule = { lists: ['organic', 'search_results'] };

  it('cuts whichever of the named lists the result carries and leaves the rest', () => {
    expect(limitLists(rule, { search_results: [1, 2, 3], related_searches: [4, 5], status: 'done' }, 2)).toEqual({
      search_results: [1, 2],
      related_searches: [4, 5],
      status: 'done',
    });
    expect(limitLists(rule, { organic: [1, 2, 3] }, 1)).toEqual({ organic: [1] });
  });

  it('returns the value untouched without a rule, without lists or when it is not an object', () => {
    expect(limitLists(undefined, { organic: [1, 2] }, 1)).toEqual({ organic: [1, 2] });
    expect(limitLists({}, { organic: [1, 2] }, 1)).toEqual({ organic: [1, 2] });
    expect(limitLists(rule, 'plain', 1)).toBe('plain');
    expect(limitLists(rule, { organic: 'not a list' }, 1)).toEqual({ organic: 'not a list' });
  });
});
