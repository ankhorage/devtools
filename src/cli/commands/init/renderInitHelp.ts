/*** Render the usage of `ankh devtools init` for interactive and automated invocations. */
export function renderInitHelp(): string {
  return `Usage: ankh devtools init [target] [options]

Initialize a standalone repository. Missing inputs are prompted in an interactive terminal;
a complete set of options runs without prompts.

Options:
  --name <package>              npm package name, for example @ankhorage/notification
  --title <title>               Human-readable project title
  --description <text>          Package, repository summary, purpose and GitHub description
  --summary <text>              Override the repository metadata summary
  --purpose <text>              Override the repository metadata purpose
  --project-type <type>         application or package; selects the initialization path
                                (default: application for --kind application, else package)
  --kind <kind>                 Repository kind, independent of project type: adapter, application, configuration, contract, infrastructure,
                                library, tooling or website
  --repository <owner/name>     GitHub repository
  --keywords <a,b,c>            Comma-separated keywords
  --license <spdx>              License identifier
  --license-file <path>         Explicit license text
  --copyright-owner <name>      Copyright owner
  --release-profile <profile>   npm or none
  --github-visibility <value>   private or public
  --reconcile-github            Adopt or create the GitHub repository
  --publish-initial-git         Publish the initial commit (requires --reconcile-github)
  --application-target <value>  Application target (universal-expo)
  --ui-framework <value>        Application UI framework (zora or none)
  --infrastructure-config <json>  Infrastructure configuration for the selected providers
  --homepage <url>              Repository homepage
  --version <semver>            Initial version
  --base-branch <branch>        Initial branch (default: main)
  --dry-run                     Plan without writing files
  -h, --help                    Show this help
`;
}
