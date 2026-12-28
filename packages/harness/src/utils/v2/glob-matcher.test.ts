import { describe, expect, test } from 'vitest';
import { createGlobMatcher } from './glob-matcher';

describe('createGlobMatcher', () => {
  test('matches basename, segment wildcards, and ** paths', () => {
    const tsFiles = createGlobMatcher({ pattern: '*.ts' });
    expect(tsFiles.match({ path: 'index.ts' })).toBe(true);
    expect(tsFiles.match({ path: 'src/nested/index.ts' })).toBe(true);
    expect(tsFiles.match({ path: 'src/nested/index.tsx' })).toBe(false);

    const deep = createGlobMatcher({ pattern: 'src/**/*.test.ts' });
    expect(deep.match({ path: 'src/a.test.ts' })).toBe(true);
    expect(deep.match({ path: 'src/a/b/c.test.ts' })).toBe(true);
    expect(deep.match({ path: 'lib/a.test.ts' })).toBe(false);

    const singleChar = createGlobMatcher({ pattern: 'file-?.txt' });
    expect(singleChar.match({ path: 'file-1.txt' })).toBe(true);
    expect(singleChar.match({ path: 'file-10.txt' })).toBe(false);
  });

  test('handles optional brace expansion', () => {
    const literal = createGlobMatcher({ pattern: 'src/*.{ts,tsx}' });
    expect(literal.match({ path: 'src/app.ts' })).toBe(false);
    expect(literal.match({ path: 'src/app.{ts,tsx}' })).toBe(true);

    const expanded = createGlobMatcher({
      pattern: 'src/**/*.{ts,tsx}',
      braceExpansion: true,
    });
    expect(expanded.match({ path: 'src/app.ts' })).toBe(true);
    expect(expanded.match({ path: 'src/nested/app.tsx' })).toBe(true);
    expect(expanded.match({ path: 'src/nested/app.js' })).toBe(false);
  });

  test('rejects overly long, deep, or over-expanded patterns', () => {
    expect(() =>
      createGlobMatcher({
        pattern: 'a'.repeat(100),
        maxPatternLength: 50,
      }),
    ).toThrow('maximum length');

    expect(() =>
      createGlobMatcher({
        pattern: Array.from({ length: 10 }, () => 'a').join('/'),
        maxSegments: 5,
      }),
    ).toThrow('maximum of 5 path segments');

    expect(() =>
      createGlobMatcher({
        pattern: '{a,b}/{c,d}/{e,f}',
        braceExpansion: true,
        maxExpandedPatterns: 4,
      }),
    ).toThrow('maximum of 4 patterns');
  });

  test('handles adversarial wildcard patterns within the cumulative step budget', () => {
    const adversarial = '*a'.repeat(30) + '*b';
    const nearMatch = 'a'.repeat(80) + 'c';
    const matcher = createGlobMatcher({
      pattern: adversarial,
      maxSteps: 5000,
    });

    const start = Date.now();
    for (let i = 0; i < 1000; i += 1) {
      matcher.match({ path: nearMatch });
      if (matcher.isBudgetExceeded()) break;
    }
    const elapsedMs = Date.now() - start;

    expect(matcher.isBudgetExceeded()).toBe(true);
    expect(matcher.match({ path: 'ab' })).toBe(false);
    expect(elapsedMs).toBeLessThan(200);
  });

  test('treats non-BMP Unicode code points as single characters for ? and * matching', () => {
    const singleChar = createGlobMatcher({ pattern: 'file-?.txt' });
    expect(singleChar.match({ path: 'file-\u{1f680}.txt' })).toBe(true);
    expect(singleChar.match({ path: 'file-\u{20000}.txt' })).toBe(true);
    expect(singleChar.match({ path: 'file-\u{1f680}\u{1f680}.txt' })).toBe(
      false,
    );

    const doubleChar = createGlobMatcher({ pattern: 'file-??.txt' });
    expect(doubleChar.match({ path: 'file-\u{1f680}.txt' })).toBe(false);
    expect(doubleChar.match({ path: 'file-\u{1f680}a.txt' })).toBe(true);

    const starPrefix = createGlobMatcher({ pattern: '*a' });
    expect(starPrefix.match({ path: '\u{1f680}a' })).toBe(true);
    expect(starPrefix.match({ path: '\u{1f680}b' })).toBe(false);
  });
});
