import { createKnipConfig } from './src/tools/knip/index.js';

export default createKnipConfig({
  entry: [
    'scripts/sync-renovate-owner.ts',
    'examples/package/src/index.ts',
    'src/tools/skills/assets/**/scripts/**/*.ts',
    'paradox.config.ts',
  ],
  ignoreBinaries: ['ankhorage-ci-impact', 'ankhorage-repository'],
  ignoreDependencies: ['fallow'],
  ignoreFiles: [
    'examples/package/prettier.config.cjs',
    'examples/monorepo/eslint.config.mjs',
    'examples/package/eslint.config.mjs',
  ],
});
