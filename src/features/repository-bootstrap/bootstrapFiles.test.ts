import { expect, test } from 'bun:test';

import { bootstrapFiles } from './bootstrapFiles.js';

test('initializes Paradox through the released JSON configuration schema', () => {
  const config = bootstrapFiles.find((file) => file.relativePath === 'paradox.config.json');

  expect(config?.mode).toBe('create-only');
  expect(config?.contents).toBe(`{
  "$schema": "https://unpkg.com/@ankhorage/paradox@0.7.0/schema/paradox.config.schema.json",
  "mode": "write",
  "output": {
    "dir": "docs"
  }
}
`);
  expect(bootstrapFiles.map((file) => file.relativePath)).not.toContain('paradox.config.ts');
});
