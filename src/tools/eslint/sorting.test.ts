import { expect, test } from 'bun:test';

import { createEslintSortingConfigs } from './sorting.js';

test('selects Bun built-ins explicitly for TypeScript and JavaScript import sorting', () => {
  const configs = createEslintSortingConfigs(['**/*.ts'], ['**/*.js']);

  for (const pattern of ['**/*.ts', '**/*.js']) {
    const config = configs.find(({ files }) => files?.includes(pattern));
    expect(config?.rules?.['perfectionist/sort-imports']).toEqual([
      'error',
      expect.objectContaining({ environment: 'bun' }),
    ]);
  }
});
