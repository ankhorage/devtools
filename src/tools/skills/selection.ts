export const BASELINE_SKILL_NAMES = [
  'ankhorage-coding-rules',
  'ankhorage-project-structure',
] as const;

export type ManagedSkillName = (typeof BASELINE_SKILL_NAMES)[number];

/*** Select the invariant Devtools-managed skills. */
export function selectManagedSkillNames(): readonly ManagedSkillName[] {
  return BASELINE_SKILL_NAMES;
}
