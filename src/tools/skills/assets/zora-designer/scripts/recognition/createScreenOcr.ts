import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ImageRecognitionApi, ScreenOcr } from '../types/screenRecognition.ts';

import { toScreenTextObservations } from './toScreenTextObservations.ts';

/*** Create local OCR evidence providers from Image's published Tesseract recognition. */
export function createScreenOcr(
  api: Pick<ImageRecognitionApi, 'recognizeTextAsync'>,
  imagePath: string,
  language?: string,
): ScreenOcr {
  const lang = language === undefined ? {} : { lang: language };
  return {
    recognizeAsync: async (image) => {
      const directory = await mkdtemp(join(tmpdir(), 'zora-designer-ocr-'));
      try {
        const regionPath = join(directory, 'region.png');
        await writeFile(regionPath, image);
        return toScreenTextObservations(
          await api.recognizeTextAsync({ input: regionPath, ...lang }),
        );
      } finally {
        await rm(directory, { force: true, recursive: true });
      }
    },
    recognizeScreenAsync: async () =>
      toScreenTextObservations(await api.recognizeTextAsync({ input: imagePath, ...lang })),
  };
}
