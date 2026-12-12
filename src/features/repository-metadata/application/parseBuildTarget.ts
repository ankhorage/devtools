import type {
  RepositoryMetadataBuildTarget,
  RepositoryMetadataBuildTargetBuilder,
  RepositoryMetadataBuildTargetCompilation,
  RepositoryMetadataBuildTargetSourceCompiler,
  RepositoryMetadataBuildTargetSources,
} from '@ankhorage/contracts/metadata';
import { isRecord, readOwnProperty } from '@ankhorage/utility/object';

import { readStringArray } from './readStringArray.js';

/*** Decode one portable build target without introducing a Devtools-local contract. */
export function parseBuildTarget(value: unknown): RepositoryMetadataBuildTarget | undefined {
  if (!isRecord(value) || !hasStringFields(value, ['language', 'framework', 'entry', 'outDir'])) {
    return undefined;
  }
  const platforms = readStringArray(value.platforms);
  const optional = parseOptionalTargetFields(value);
  if (platforms === undefined || optional === undefined) return undefined;
  return {
    language: value.language,
    framework: value.framework,
    platforms,
    entry: value.entry,
    outDir: value.outDir,
    ...optional,
  };
}

/*** Decode the optional target fields, rejecting the whole target when any present field is invalid. */
function parseOptionalTargetFields(
  value: Record<string, unknown>,
):
  | Partial<
      Pick<RepositoryMetadataBuildTarget, 'builder' | 'compilation' | 'sourceCompiler' | 'sources'>
    >
  | undefined {
  const sourceValue = readOwnProperty<unknown>(value, 'sources');
  const builderValue = readOwnProperty<unknown>(value, 'builder');
  const compilation = readOwnProperty<unknown>(value, 'compilation');
  const sourceCompilerValue = readOwnProperty<unknown>(value, 'sourceCompiler');
  const sources = parseBuildTargetSources(sourceValue);
  const builder = parseBuildTargetBuilder(builderValue);
  const sourceCompiler = parseBuildTargetSourceCompiler(sourceCompilerValue);
  if (
    (sourceValue !== undefined && sources === undefined) ||
    (builderValue !== undefined && builder === undefined) ||
    (compilation !== undefined && !isBuildTargetCompilation(compilation)) ||
    (sourceCompilerValue !== undefined && sourceCompiler === undefined)
  ) {
    return undefined;
  }
  return {
    ...(sources === undefined ? {} : { sources }),
    ...(builder === undefined ? {} : { builder }),
    ...(compilation === undefined ? {} : { compilation }),
    ...(sourceCompiler === undefined ? {} : { sourceCompiler }),
  };
}

/*** Decode the repository-relative reference to the repository-owned source compiler configuration; unsupported members are rejected like the canonical metadata decoder. */
function parseBuildTargetSourceCompiler(
  value: unknown,
): RepositoryMetadataBuildTargetSourceCompiler | undefined {
  if (
    !isRecord(value) ||
    Object.keys(value).some((key) => key !== 'config') ||
    typeof value.config !== 'string' ||
    value.config.length === 0
  ) {
    return undefined;
  }
  return { config: value.config };
}

/*** Accept only the compilation profiles published by the Contracts package. */
function isBuildTargetCompilation(
  value: unknown,
): value is RepositoryMetadataBuildTargetCompilation {
  return value === 'emit' || value === 'source';
}

/*** Decode explicit compiler inputs without inferring them from public package exports. */
function parseBuildTargetSources(value: unknown): RepositoryMetadataBuildTargetSources | undefined {
  if (!isRecord(value)) return undefined;
  const entries = value.entries === undefined ? undefined : readStringArray(value.entries);
  const include = value.include === undefined ? undefined : readStringArray(value.include);
  if (
    (value.entries !== undefined && entries === undefined) ||
    (value.include !== undefined && include === undefined)
  ) {
    return undefined;
  }
  return {
    ...(entries === undefined ? {} : { entries }),
    ...(include === undefined ? {} : { include }),
  };
}

/*** Decode an optional package script key without carrying executable command text in metadata. */
function parseBuildTargetBuilder(value: unknown): RepositoryMetadataBuildTargetBuilder | undefined {
  return isRecord(value) && typeof value.script === 'string' && value.script.length > 0
    ? { script: value.script }
    : undefined;
}

/*** Check required string-valued target fields. */
function hasStringFields(
  value: Record<string, unknown>,
  fields: readonly string[],
): value is Record<string, string> {
  const entries = new Map(Object.entries(value));
  return fields.every((field) => {
    const text = entries.get(field);
    return typeof text === 'string' && text.length > 0;
  });
}
