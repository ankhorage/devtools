import { expect, test } from 'bun:test';

import { BASELINE_SKILL_NAMES, selectManagedSkillNames } from './selection.js';

test('selects only baseline managed skills', () => {
  expect(BASELINE_SKILL_NAMES).toContain('ankhorage-coding-rules');
  expect(BASELINE_SKILL_NAMES).toContain('ankhorage-project-structure');
  expect(selectManagedSkillNames()).toEqual([
    'ankhorage-coding-rules',
    'ankhorage-project-structure',
  ]);
});
