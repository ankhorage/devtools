import type { ApmUpdateDescriptor } from '@ankhorage/apm/types';

/*** Construct a supported owner history without requiring a migration script for every release. */
export function descriptor(): ApmUpdateDescriptor {
  return {
    compatibility: [],
    effects: [],
    history: {
      downgrade: 'unsupported',
      supported: [{ mode: 'no-migration', sourceRange: '>=1.0.0 <3.0.0' }],
      unsupported: [{ reason: 'Manual upgrade required.', sourceRange: '<1.0.0' }],
    },
    migrations: [],
    owner: { name: 'apm-owner-fixture', version: '2.0.0' },
    projections: [],
    protocolVersion: 1,
    schemaVersion: 1,
  };
}

/*** Describe a single package-owned projection requiring executable handlers. */
export function projectionDescriptor(): ApmUpdateDescriptor {
  return {
    ...descriptor(),
    extension: { export: './apm' },
    projections: [
      {
        claims: [{ kind: 'file', path: 'generated.json' }],
        id: 'fixture-projection',
        reason: 'Fixture generation policy.',
        requiresExtension: true,
      },
    ],
  };
}

/*** Construct an immutable candidate for source-level validator tests. */
export function candidate(value: ApmUpdateDescriptor) {
  return {
    descriptor: value,
    descriptorSource: JSON.stringify(value),
    integrity: 'sha512-fixture',
    packageJson: manifest(),
  };
}

/*** Build a published package fixture with intentional script and conditional-export coverage. */
export function manifest() {
  return {
    ankh: { apm: { descriptor: './apm/update.json', protocolVersion: 1 } },
    exports: {
      './apm': {
        default: './dist/apm.js',
        node: { import: './dist/apm.js' },
        types: './dist/apm.d.ts',
      },
    },
    files: ['apm', 'dist'],
    name: 'apm-owner-fixture',
    scripts: { prepack: "node -e \"require('node:fs').writeFileSync('lifecycle-ran', 'yes')\"" },
    type: 'module',
    version: '2.0.0',
  };
}
