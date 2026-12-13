import type { Linter } from 'eslint';

export type FlatConfigItem = Linter.Config;

export interface RestrictedImport {
  readonly message: string;
  readonly name: string;
}

export type DevtoolsEslintProfile = 'auto' | 'base' | 'next' | 'react' | 'react-native';
export type ResolvedDevtoolsEslintProfile = Exclude<DevtoolsEslintProfile, 'auto'>;

export interface DevtoolsConfigOptions {
  readonly files: string[];
  readonly project: string[];
  readonly tsconfigRootDir: string;
  readonly additionalIgnores?: string[];
  readonly allowDefaultProject?: string[];
  readonly includePrettier?: boolean;
  /** JavaScript files that use the shared non-type-aware policy. */
  readonly javascriptFiles?: string[];
  readonly overrides?: FlatConfigItem[];
  readonly packageJsonPath?: string;
  readonly profile?: DevtoolsEslintProfile;
  readonly restrictedImports?: RestrictedImport[];
}
