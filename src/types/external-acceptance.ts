/** One trustworthy workflow step that executes a declared external suite script. */
export interface ExternalSuiteInvocation {
  readonly jobPattern: RegExp;
  readonly script: string;
  readonly stepPattern: RegExp;
  readonly workflow: string;
}

/** The fields of a GitHub Actions workflow run that decide whether it is release evidence. */
export interface AcceptanceRun {
  readonly head_branch: string;
  readonly head_sha: string;
  readonly id: number;
  readonly path: string;
  readonly status: string;
}

/** The fields of a GitHub Actions job that prove a suite step executed successfully. */
export interface AcceptanceJob {
  readonly conclusion: null | string;
  readonly head_sha: string;
  readonly name: string;
  readonly steps?: readonly { readonly conclusion: null | string; readonly name: string }[];
}

export interface ExternalAcceptanceVerdict {
  readonly failures: readonly string[];
  readonly pending: readonly string[];
}
