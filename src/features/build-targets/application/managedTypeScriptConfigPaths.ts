/*** Name the TypeScript configuration files canonically owned by Devtools build targets. */
export const managedTypeScriptConfigPaths = {
  base: 'tsconfig.base.json',
  native: 'tsconfig.native.json',
  web: 'tsconfig.web.json',
} as const;
