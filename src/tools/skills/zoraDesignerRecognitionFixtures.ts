import type {
  ScreenComponentMeta,
  ScreenOcrResult,
  ScreenRect,
  ScreenVisualNode,
} from './assets/zora-designer/scripts/types/screenRecognition.ts';

export const SCREEN: ScreenComponentMeta = component('Screen', 'layout', {
  allowedChildren: ['Text', 'Button', 'MissingElement', 'TileGrid'],
  description: 'Screen page layout',
});
export const TEXT: ScreenComponentMeta = component('Text', 'component', {
  props: { text: { type: 'string' } },
});
export const BUTTON: ScreenComponentMeta = component('Button', 'component', {
  props: { label: { type: 'string' }, onPress: { type: 'action' } },
});
export const MISSING: ScreenComponentMeta = component('MissingElement', 'component', {
  manifestPolicy: { kind: 'unresolved-element' },
});
export const TILE_GRID: ScreenComponentMeta = component('TileGrid', 'pattern', {
  blueprint: {
    defaultProps: {
      tiles: [
        { id: 'a', title: 'A' },
        { id: 'b', title: 'B' },
      ],
    },
  },
  description: 'Grid of repeated tiles',
  props: {
    layout: { enum: ['grid', 'vertical'], type: 'enum' },
    tiles: {
      itemSchema: [
        { key: 'id', schema: { type: 'string' } },
        { key: 'title', schema: { type: 'string' } },
      ],
      type: 'array',
    },
  },
});

/*** Build a minimal valid owner component with test-specific overrides. */
export function component(
  name: string,
  category: string,
  overrides: Partial<ScreenComponentMeta> = {},
): ScreenComponentMeta {
  return {
    allowedChildren: [],
    category,
    directManifestNode: true,
    name,
    props: {},
    ...overrides,
  };
}

/*** Create a rectangle value. */
export function rect(x: number, y: number, width: number, height: number): ScreenRect {
  return { height, width, x, y };
}

/*** Create one visual node with optional text evidence. */
export function node(
  id: string,
  bounds: ScreenRect,
  children: readonly ScreenVisualNode[] = [],
  text?: string,
): ScreenVisualNode {
  return {
    arrangement: 'none',
    bounds,
    children,
    id,
    repeated: false,
    ...(text === undefined ? {} : { text }),
  };
}

/*** Create one OCR word. */
export function word(text: string, bounds: ScreenRect, confidence: number) {
  return { bounds, confidence, text };
}

/*** Create one OCR line. */
export function line(
  text: string,
  bounds: ScreenRect,
  confidence: number,
  words: ReturnType<typeof word>[],
) {
  return { ...word(text, bounds, confidence), words };
}

/*** Create one OCR result from lines. */
export function ocrResult(lines: ReturnType<typeof line>[]): ScreenOcrResult {
  return { confidence: 90, lines, text: lines.map((entry) => entry.text).join('\n') };
}
