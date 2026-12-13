import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const ICON_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M2 2h20v20H2z"/></svg>';
export const IMAGE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a7x8AAAAASUVORK5CYII=',
  'base64',
);

/*** Create manifest configuration shared by the asset scaffolding fixture. */
export function createFixtureManifest(theme: Record<string, unknown>): Record<string, unknown> {
  return {
    activeThemeId: 'evidence-theme',
    infra: { modules: {} },
    metadata: {
      category: 'business_productivity',
      name: 'Evidence Board',
      slug: 'evidence-board',
      themeId: 'evidence-theme',
      version: '1.0.0',
    },
    settings: { localization: { defaultLocale: 'en', locales: ['en'] } },
    themes: { 'evidence-theme': theme },
  };
}

/*** Create separate screen evidence, image content and SVG with runtime references. */
export async function createAssetFixture(root: string) {
  await mkdir(join(root, 'assets/images/svg'), { recursive: true });
  await mkdir(join(root, 'assets/screens'), { recursive: true });
  await writeFile(join(root, 'assets/images/svg/book.svg'), ICON_SVG);
  await writeFile(join(root, 'assets/images/cover.png'), IMAGE_PNG);
  await writeFile(join(root, 'assets/screens/home.png'), IMAGE_PNG);
  const assets = createAssetEntries();
  const bundle = {
    assets,
    screens: [{ sourcePath: 'assets/screens/home.png', targetPath: 'assets/screens/home.png' }],
  };
  const bundlePath = join(root, 'design-assets.json');
  await writeFile(bundlePath, JSON.stringify(bundle));
  const manifest = {
    media: {
      assets: Object.fromEntries(
        assets.map((asset) => [
          asset.mediaId,
          {
            contentType: asset.contentType,
            id: asset.mediaId,
            kind: 'image',
            source: { kind: 'bundled', path: asset.targetPath },
          },
        ]),
      ),
    },
    navigator: {
      routes: [{ icon: { source: { mediaId: 'book' } }, name: 'home', screenId: 'home' }],
      type: 'stack',
    },
    screens: {
      home: {
        id: 'home',
        name: 'Home',
        root: { id: 'cover-image', props: { source: { mediaId: 'cover' } }, type: 'Image' },
      },
    },
  };
  return { bundle, bundlePath, manifest };
}

/*** Describe the reusable icon and image inputs independently of filesystem setup. */
function createAssetEntries() {
  return [
    {
      contentType: 'image/svg+xml',
      mediaId: 'book',
      role: 'icon',
      sourcePath: 'assets/images/svg/book.svg',
      targetPath: 'assets/images/svg/book.svg',
      usages: ['/navigator/routes/0/icon/source'],
    },
    {
      contentType: 'image/png',
      mediaId: 'cover',
      role: 'image',
      sourcePath: 'assets/images/cover.png',
      targetPath: 'assets/images/cover.png',
      usages: ['/screens/home/root/props/source'],
    },
  ];
}
