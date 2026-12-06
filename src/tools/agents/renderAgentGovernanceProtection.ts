/*** Render the canonical policy that keeps agents from changing their own governance. */
export function renderAgentGovernanceProtection(): string {
  return `## Agent governance and self-modification

Agents are consumers of governance policy, not its owners.

Never independently modify, remove, weaken, replace, override, or circumvent:

- \`AGENTS.md\` and \`AGENTS.override.md\`
- Global and project-level agent instructions
- Agent governance policies
- Skill instructions and activation policies
- Managed instruction generators
- Governance validation tests
- Managed-file ownership manifests and integrity hashes
- Plugin activation settings
- CI requirements and repository protection rules

Changes require explicit authorization for the specific governance change in the
current task. Ordinary implementation, bug fixing, review, validation, CI
failure, release preparation, or task completion never constitutes such
authorization.

If a governance rule prevents implementation, report the conflict. Do not
rewrite the rule. Never introduce alternative instruction files or overrides to
circumvent governance.

Canonical synchronization of unchanged, published governance through the
existing Devtools mechanism remains permitted.

Once the requested implementation and mandatory validation are complete,
deliver the result and STOP.

`;
}
