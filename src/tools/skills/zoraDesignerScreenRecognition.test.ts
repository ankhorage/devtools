import { describe, expect, it } from 'bun:test';

import { consumeScreenVisualRepeatedProps } from './assets/zora-designer/scripts/recognition/consumeScreenVisualRepeatedProps.ts';
import { consumeScreenVisualTextProps } from './assets/zora-designer/scripts/recognition/consumeScreenVisualTextProps.ts';
import { groupRepeatedScreenVisualChildren } from './assets/zora-designer/scripts/recognition/groupRepeatedScreenVisualChildren.ts';
import { matchScreenComponentTree } from './assets/zora-designer/scripts/recognition/matchScreenComponentTree.ts';
import type { ScreenVisualNode } from './assets/zora-designer/scripts/types/screenRecognition.ts';
import {
  BUTTON,
  component,
  MISSING,
  node,
  rect,
  SCREEN,
  TEXT,
  TILE_GRID,
} from './zoraDesignerRecognitionFixtures.ts';

describe('groupRepeatedScreenVisualChildren', () => {
  it('groups aligned similar siblings and leaves dissimilar siblings alone', () => {
    const segments = groupRepeatedScreenVisualChildren([
      node('a', { height: 40, width: 100, x: 0, y: 0 }),
      node('b', { height: 40, width: 100, x: 0, y: 50 }),
      node('c', { height: 40, width: 100, x: 0, y: 100 }),
      node('d', { height: 200, width: 30, x: 150, y: 300 }),
    ]);

    expect(segments.map((segment) => segment.map((entry) => entry.id))).toEqual([
      ['a', 'b', 'c'],
      ['d'],
    ]);
  });
});

describe('consumeScreenVisualTextProps', () => {
  it('maps visible text onto declared string props in owner order', () => {
    const visual = node('region-001', rect(0, 0, 100, 40), [
      node('region-002', rect(0, 0, 100, 20), [], 'Hello'),
      node('region-003', rect(0, 20, 100, 20), [], 'World'),
    ]);
    const meta = component('Card', 'component', {
      i18n: { fields: [{ defaultTextProp: 'title' }] },
      props: { body: { type: 'string' }, title: { type: 'string' } },
    });

    expect(consumeScreenVisualTextProps(visual, meta)).toEqual({ title: 'Hello', body: 'World' });
  });

  it('refuses to discard a large untexted region or to overflow declared props', () => {
    const untexted = node('region-001', rect(0, 0, 100, 100), [
      node('region-002', rect(0, 0, 90, 90)),
      node('region-003', rect(0, 0, 10, 10), [], 'Hi'),
    ]);
    const crowded = node('region-004', rect(0, 0, 100, 40), [
      node('region-005', rect(0, 0, 10, 10), [], 'One'),
      node('region-006', rect(0, 20, 10, 10), [], 'Two'),
    ]);

    expect(consumeScreenVisualTextProps(untexted, TEXT)).toBeUndefined();
    expect(consumeScreenVisualTextProps(crowded, TEXT)).toBeUndefined();
  });
});

describe('consumeScreenVisualRepeatedProps', () => {
  it('fills one owner-declared array prop from repeated visible text', () => {
    const visual: ScreenVisualNode = {
      ...node('group-region-001-region-002', rect(0, 0, 200, 50), [
        node('region-001', rect(0, 0, 90, 50), [], 'First'),
        node('region-002', rect(100, 0, 90, 50), [], 'Second'),
      ]),
      arrangement: 'horizontal',
      repeated: true,
    };

    expect(consumeScreenVisualRepeatedProps(visual, TILE_GRID)).toEqual({
      tiles: [
        { id: 'a', title: 'First' },
        { id: 'b', title: 'Second' },
      ],
    });
  });

  it('requires matching blueprint cardinality', () => {
    const visual: ScreenVisualNode = {
      ...node('group', rect(0, 0, 300, 50), [
        node('r1', rect(0, 0, 90, 50), [], 'One'),
        node('r2', rect(100, 0, 90, 50), [], 'Two'),
        node('r3', rect(200, 0, 90, 50), [], 'Three'),
      ]),
      repeated: true,
    };

    expect(consumeScreenVisualRepeatedProps(visual, TILE_GRID)).toBeUndefined();
  });
});

describe('matchScreenComponentTree', () => {
  it('maps text regions to metadata matches under a ZORA screen root', () => {
    const root: ScreenVisualNode = node('image', rect(0, 0, 200, 300), [
      node('region-001', rect(10, 10, 100, 30), [], 'Welcome'),
    ]);

    const result = matchScreenComponentTree({
      components: [SCREEN, TEXT, BUTTON, MISSING],
      minConfidence: 0.42,
      root,
      screenId: 'home',
      unresolvedComponentName: 'MissingElement',
    });

    expect(result.root).toMatchObject({ id: 'home-screen', type: 'Screen' });
    expect(result.root.children?.[0]).toMatchObject({
      id: 'home-region-001',
      props: { text: 'Welcome' },
      type: 'Text',
    });
    expect(result.candidates.some((entry) => entry.nodeId === 'image')).toBe(true);
    expect(result.confidence).toBeGreaterThan(0);
  });

  it('keeps interactive metadata below the gate and reports owner-declared unresolved regions', () => {
    const root: ScreenVisualNode = node('image', rect(0, 0, 200, 300), [
      node('region-001', rect(10, 10, 100, 30)),
    ]);

    const result = matchScreenComponentTree({
      components: [SCREEN, BUTTON, MISSING],
      minConfidence: 0.42,
      root,
      screenId: 'home',
      unresolvedComponentName: 'MissingElement',
    });

    expect(result.root.children?.[0]?.type).toBe('MissingElement');
    expect(result.diagnostics.map((diagnostic) => diagnostic.kind)).toContain('unresolved');
  });

  it('fails when no component can represent the screen root', () => {
    expect(() =>
      matchScreenComponentTree({
        components: [TEXT],
        minConfidence: 0.42,
        root: node('image', rect(0, 0, 10, 10)),
        screenId: 'home',
      }),
    ).toThrow('No direct manifest component can represent the analyzed screen root.');
  });
});
