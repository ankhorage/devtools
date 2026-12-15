import type { StructureDescriptorDocument } from '@ankhorage/structure';

export interface StructureGenerationRoot {
  readonly export: string;
  readonly source: string;
}

export interface StructureGenerationConfig {
  readonly output: string;
  readonly roots: Readonly<Record<string, StructureGenerationRoot>>;
}

export interface StructureGenerationPackage {
  readonly config: StructureGenerationConfig;
  readonly name: string;
  readonly version: string;
}

export interface StructureGenerationArtifact {
  readonly document: StructureDescriptorDocument;
  readonly fingerprint: string;
  readonly source: string;
}

export interface StructureGenerationResult {
  readonly applicable: boolean;
  readonly changed: boolean;
  readonly current: boolean;
  readonly fingerprint?: string;
  readonly outputPath?: string;
}

export interface StructureGenerationWorkspacePort {
  readonly generateArtifactAsync: (
    packageConfig: StructureGenerationPackage,
  ) => Promise<StructureGenerationArtifact>;
  readonly readOutputAsync: (relativePath: string) => Promise<null | string>;
  readonly readPackageAsync: () => Promise<null | StructureGenerationPackage>;
  readonly writeOutputAsync: (relativePath: string, source: string) => Promise<void>;
}
