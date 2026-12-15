import { afterEach, describe, expect, it } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories.splice(0).map((path) => rm(path, { force: true, recursive: true })),
  );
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
  it('recognizes regional crops through a temporary file that is always removed', async () => {
    const seen: { input: string; lang?: string }[] = [];
    const ocr = createScreenOcr(
      {
        recognizeTextAsync: (input) => {
          seen.push(input);
          return Promise.resolve(ocrResult([line('Hi', rect(1, 2, 3, 4), 90, [])]));
        },
      },
      '/screens/home.png',
      'deu',
    );

    const regional = await ocr.recognizeAsync(Uint8Array.from([1, 2, 3]));
    await ocr.recognizeScreenAsync();

    expect(regional).toEqual([{ bounds: rect(1, 2, 3, 4), confidence: 0.9, text: 'Hi' }]);
    expect(seen.map((entry) => entry.lang)).toEqual(['deu', 'deu']);
    expect(seen[1]?.input).toBe('/screens/home.png');
    expect(await Bun.file(seen[0]?.input ?? '').exists()).toBe(false);
  });
});

describe('analyzeScreenImageAsync', () => {
  it('attaches screen OCR and recovers textless regions through Image primitives', async () => {
    const imagePath = await createRegionImage();
    const crops: number[] = [];
    const ocr = createRecordingOcr(crops);

    const result = await analyzeScreenImageAsync(createApi(), imagePath, {
      components: [SCREEN, TEXT, MISSING],
      ocr,
      screen: { id: 'home', name: 'Home', title: 'Home' },
      unresolvedComponentName: 'MissingElement',
    });

    expect(result.screen).toMatchObject({ id: 'home', name: 'Home', title: 'Home' });
    expect(result.screen.root.type).toBe('Screen');
    expect(crops.length).toBe(1);
    expect(JSON.stringify(result.graph)).toContain('Title');
    expect(JSON.stringify(result.graph)).toContain('Recovered');
  });

  it('keeps unavailable OCR supplementary by reporting a diagnostic', async () => {
    const imagePath = await createRegionImage();
    const result = await analyzeScreenImageAsync(createApi(), imagePath, {
      components: [SCREEN, TEXT, MISSING],
      ocr: {
        recognizeAsync: () => Promise.resolve([]),
        recognizeScreenAsync: () => Promise.reject(new Error('trained data unavailable')),
      },
      screen: { id: 'home', name: 'Home' },
      unresolvedComponentName: 'MissingElement',
    });

    expect(result.diagnostics).toContainEqual({
      kind: 'ocr',
      message: 'OCR evidence was unavailable: trained data unavailable',
    });
    expect(result.screen.root.type).toBe('Screen');
  });

  it('requires owner component metadata', async () => {
    const error = await analyzeScreenImageAsync(createApi(), '/missing.png', {
      components: [],
      screen: { id: 'home', name: 'Home' },
    }).catch((reason: unknown) => reason);

    expect(String(error)).toContain('requires at least one component metadata entry');
  });
});

/*** Compose real Image graph and OCR recovery primitives around deterministic pixel inputs. */
function createApi(): ImageRecognitionApi {
  return {
    attachOcrObservations,
    createVisualGraph,
    detectContourRegionsAsync: () =>
      Promise.resolve([{ bounds: rect(10, 10, 100, 40) }, { bounds: rect(10, 80, 100, 60) }]),
    normalizeImageRgbaAsync: () =>
      Promise.resolve({ data: new Uint8Array(200 * 300 * 4), height: 300, width: 200 }),
    recognizeTextAsync: () => Promise.reject(new Error('not used')),
    recoverRegionOcrObservationsAsync,
  };
}

/*** Write one real PNG so regional OCR crops can be extracted. */
async function createRegionImage(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), 'devtools-zora-recognition-'));
  temporaryDirectories.push(directory);
  const path = join(directory, 'screen.png');
  await writeFile(
    path,
    await sharp({
      create: { background: '#ffffff', channels: 3, height: 300, width: 200 },
    })
      .png()
      .toBuffer(),
  );
  return path;
}

/*** Create OCR evidence that records each regional crop size it receives. */
function createRecordingOcr(crops: number[]) {
  return {
    recognizeAsync: (image: Uint8Array) => {
      crops.push(image.byteLength);
      return Promise.resolve([{ bounds: rect(0, 0, 20, 10), confidence: 0.9, text: 'Recovered' }]);
    },
    recognizeScreenAsync: () =>
      Promise.resolve([{ bounds: rect(30, 10, 60, 10), confidence: 0.95, text: 'Title' }]),
  };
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
