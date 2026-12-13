import type { Linter } from 'eslint';

export type FlatConfigItem = Linter.Config;

export interface RestrictedImport {
  readonly message: string;
  readonly name: string;
}

export type DevtoolsEslintProfile = 'auto' | 'base' | 'next' | 'react' | 'react-native';
export type ResolvedDevtoolsEslintProfile = Exclude<DevtoolsEslintProfile, 'auto'>;

/** Defines the source scope that explicitly opts into immutability enforcement. */
export interface ImmutabilityPolicy {
  /** Defaults to every configured TypeScript and JavaScript source file; selected globs are intersected with those sources. */
  readonly files?: string[];
}

export interface DevtoolsConfigOptions {
  readonly files: string[];
  readonly project: string[];
  readonly tsconfigRootDir: string;
  readonly additionalIgnores?: string[];
  readonly allowDefaultProject?: string[];
  /** Enables the shared mutation and reassignment policy for the selected source scope. */
  readonly immutability?: ImmutabilityPolicy;
  readonly includePrettier?: boolean;
  /** JavaScript files that use the shared non-type-aware policy. */
  readonly javascriptFiles?: string[];
  readonly overrides?: FlatConfigItem[];
  readonly packageJsonPath?: string;
  readonly profile?: DevtoolsEslintProfile;
  readonly restrictedImports?: RestrictedImport[];
}
