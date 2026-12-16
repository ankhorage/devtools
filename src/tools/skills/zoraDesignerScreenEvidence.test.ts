import { describe, expect, it } from 'bun:test';

import sharp from 'sharp';

import {
  attachOcrObservations,
  createVisualGraph,
  recoverRegionOcrObservationsAsync,
} from '@ankhorage/image';

import { analyzeScreenImageAsync } from './assets/zora-designer/scripts/recognition/analyzeScreenImageAsync.ts';
import { createScreenOcr } from './assets/zora-designer/scripts/recognition/createScreenOcr.ts';
import { toScreenTextObservations } from './assets/zora-designer/scripts/recognition/toScreenTextObservations.ts';
import type {
  ImageRecognitionApi,
  ScreenComponentMeta,
  ScreenOcrResult,
  ScreenRect,
} from './assets/zora-designer/scripts/types/screenRecognition.ts';

const SCREEN = component('Screen', 'layout', {
  allowedChildren: ['Text', 'MissingElement'],
  description: 'Screen page layout',
});
const TEXT = component('Text', 'component', { props: { text: { type: 'string' } } });
const MISSING = component('MissingElement', 'component', {
  manifestPolicy: { kind: 'unresolved-element' },
});

describe('toScreenTextObservations', () => {
  it('drops oversized low-confidence glyphs and normalizes confidence', () => {
    const result = ocrResult([
      line('> Settings', rect(0, 0, 120, 20), 70, [
        word('>', rect(0, 0, 10, 40), 30),
        word('Settings', rect(20, 0, 100, 20), 95),
      ]),
    ]);

    expect(toScreenTextObservations(result)).toEqual([
      { bounds: rect(20, 0, 100, 20), confidence: 0.95, text: 'Settings' },
    ]);
  });

  it('falls back to whole-image text when no line geometry exists', () => {
    expect(toScreenTextObservations({ confidence: 88, lines: [], text: ' Plain ' })).toEqual([
      { confidence: 0.88, text: 'Plain' },
    ]);
  });
});

describe('createScreenOcr', () => {
  it('reads in-memory bytes with automatic screen and single-line regional segmentation', async () => {
    const seen: Parameters<ImageRecognitionApi['recognizeTextAsync']>[0][] = [];
    const screen = Uint8Array.from([9, 9]);
    const crop = Uint8Array.from([1, 2, 3]);
    const ocr = createScreenOcr(
      {
        recognizeTextAsync: (input) => {
          seen.push(input);
          return Promise.resolve(ocrResult([line('Hi', rect(1, 2, 3, 4), 90, [])]));
        },
      },
      screen,
      { lang: 'deu', langPath: '/data/tessdata' },
    );

    const regional = await ocr.recognizeAsync(crop);
    await ocr.recognizeScreenAsync();

    expect(regional).toEqual([{ bounds: rect(1, 2, 3, 4), confidence: 0.9, text: 'Hi' }]);
    expect(seen).toEqual([
      { input: crop, lang: 'deu', langPath: '/data/tessdata', mode: 'single-line' },
      { input: screen, lang: 'deu', langPath: '/data/tessdata', mode: 'auto' },
    ]);
  });

  it('passes only the required langPath when no language is set', async () => {
    const seen: object[] = [];
    const ocr = createScreenOcr(
      {
        recognizeTextAsync: (input) => {
          seen.push(input);
          return Promise.resolve(ocrResult([]));
        },
      },
      Uint8Array.from([1]),
      { langPath: '/data/tessdata' },
    );
    await ocr.recognizeScreenAsync();
    expect(seen).toEqual([
      { input: Uint8Array.from([1]), langPath: '/data/tessdata', mode: 'auto' },
    ]);
  });
});

describe('analyzeScreenImageAsync', () => {
  it('runs OCR on the normalized encoded bytes and recovers textless regions', async () => {
    const encoded = await createEncodedScreen();
    const calls: { input: Uint8Array; mode?: string }[] = [];

    const result = await analyzeScreenImageAsync(createApi(encoded, calls), '/screens/home.png', {
      components: [SCREEN, TEXT, MISSING],
      ocr: { lang: 'eng', langPath: '/data/tessdata' },
      screen: { id: 'home', name: 'Home', title: 'Home' },
      unresolvedComponentName: 'MissingElement',
    });

    expect(result.screen).toMatchObject({ id: 'home', name: 'Home', title: 'Home' });
    expect(result.screen.root.type).toBe('Screen');
    expect(calls[0]).toMatchObject({ input: encoded, mode: 'auto' });
    expect(calls.slice(1).every((call) => call.mode === 'single-line')).toBe(true);
    expect(calls.length).toBe(2);
    expect(JSON.stringify(result.graph)).toContain('Title');
    expect(JSON.stringify(result.graph)).toContain('Recovered');
  });

  it('keeps unavailable OCR supplementary by reporting a diagnostic', async () => {
    const result = await analyzeScreenImageAsync(
      {
        ...createApi(await createEncodedScreen(), []),
        recognizeTextAsync: () => Promise.reject(new Error('trained data unavailable')),
      },
      '/screens/home.png',
      {
        components: [SCREEN, TEXT, MISSING],
        ocr: { langPath: '/data/tessdata' },
        screen: { id: 'home', name: 'Home' },
        unresolvedComponentName: 'MissingElement',
      },
    );

    expect(result.diagnostics).toContainEqual({
      kind: 'ocr',
      message: 'OCR evidence was unavailable: trained data unavailable',
    });
    expect(result.screen.root.type).toBe('Screen');
  });

  it('requires owner component metadata', async () => {
    const error = await analyzeScreenImageAsync(createApi(new Uint8Array(), []), '/missing.png', {
      components: [],
      screen: { id: 'home', name: 'Home' },
    }).catch((reason: unknown) => reason);

    expect(String(error)).toContain('requires at least one component metadata entry');
  });
});

/*** Compose real Image graph and OCR recovery primitives around deterministic pixel inputs. */
function createApi(
  encoded: Uint8Array,
  calls: { input: Uint8Array; mode?: string }[],
): ImageRecognitionApi {
  return {
    attachOcrObservations,
    createVisualGraph,
    detectContourRegionsAsync: () =>
      Promise.resolve([{ bounds: rect(10, 10, 100, 40) }, { bounds: rect(10, 80, 100, 60) }]),
    normalizeImageRgbaAsync: () =>
      Promise.resolve({ data: new Uint8Array(200 * 300 * 4), encoded, height: 300, width: 200 }),
    recognizeTextAsync: (input) => {
      calls.push(
        input.mode === undefined
          ? { input: input.input }
          : { input: input.input, mode: input.mode },
      );
      return Promise.resolve(
        input.mode === 'single-line'
          ? ocrResult([line('Recovered', rect(0, 0, 20, 10), 90, [])])
          : ocrResult([line('Title', rect(30, 10, 60, 10), 95, [])]),
      );
    },
    recoverRegionOcrObservationsAsync,
  };
}

/*** Encode one blank PNG in memory, standing in for Image's normalized screen bytes. */
async function createEncodedScreen(): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({
      create: { background: '#ffffff', channels: 3, height: 300, width: 200 },
    })
      .png()
      .toBuffer(),
  );
}

/*** Build a minimal valid owner component with test-specific overrides. */
function component(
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
function rect(x: number, y: number, width: number, height: number): ScreenRect {
  return { height, width, x, y };
}

/*** Create one OCR word. */
function word(text: string, bounds: ScreenRect, confidence: number) {
  return { bounds, confidence, text };
}

/*** Create one OCR line. */
function line(
  text: string,
  bounds: ScreenRect,
  confidence: number,
  words: ReturnType<typeof word>[],
) {
  return { ...word(text, bounds, confidence), words };
}

/*** Create one OCR result from lines. */
function ocrResult(lines: ReturnType<typeof line>[]): ScreenOcrResult {
  return { confidence: 90, lines, text: lines.map((entry) => entry.text).join('\n') };
}
