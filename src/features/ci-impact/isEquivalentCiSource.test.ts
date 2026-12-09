import { expect, test } from 'bun:test';

import { isEquivalentCiSource } from './isEquivalentCiSource.js';

const normalized = () => 'canonical formatter output';

test('accepts equivalent implementation layout', () => {
  expect(
    isEquivalentCiSource('src/value.ts', 'const value=1;', 'const value = 1;\n', normalized),
  ).toBe(true);
});

test('rejects changes to values and automatic semicolon insertion semantics', () => {
  expect(
    isEquivalentCiSource('src/value.ts', 'const value = 1;', 'const value = 2;', normalized),
  ).toBe(false);
  expect(
    isEquivalentCiSource(
      'src/value.ts',
      'function f() { return\n1; }',
      'function f() { return 1; }',
      normalized,
    ),
  ).toBe(false);
});

test('rejects unsafe paths, directives and unequal formatter output', () => {
  expect(
    isEquivalentCiSource('src/value.test.ts', 'const value=1;', 'const value = 1;', normalized),
  ).toBe(false);
  expect(
    isEquivalentCiSource(
      'src/value.ts',
      '// @ts-expect-error\nconst value=1;',
      '// @ts-expect-error\nconst value = 1;',
      normalized,
    ),
  ).toBe(false);
  expect(
    isEquivalentCiSource('src/value.ts', 'const value=1;', 'const value = 1;', (source) => source),
  ).toBe(false);
});

test('rejects malformed syntax and meaningful JSX text changes', () => {
  expect(isEquivalentCiSource('src/value.ts', 'const value = ;', 'const value=;', normalized)).toBe(
    false,
  );
  expect(
    isEquivalentCiSource(
      'src/value.tsx',
      'const value = <span>A B</span>;',
      'const value = <span>AB</span>;',
      normalized,
    ),
  ).toBe(false);
});
