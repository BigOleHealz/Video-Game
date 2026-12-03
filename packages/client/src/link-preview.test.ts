import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');

describe('link preview', () => {
  it('has absolute og:image and twitter:image URLs that point at files in public/', () => {
    for (const name of ['og:image', 'twitter:image']) {
      const m = html.match(new RegExp(`(?:property|name)="${name}" content="(https://[^"]+)"`));
      expect(m, name).not.toBeNull();
      expect(existsSync(join(root, 'public', new URL(m![1]!).pathname))).toBe(true);
    }
    expect(html).toContain('name="twitter:card" content="summary_large_image"');
  });

  it('links every icon and the manifest to files that exist', () => {
    for (const m of html.matchAll(/<link rel="(?:icon|apple-touch-icon|manifest)" href="(\/[^"]+)"/g)) expect(existsSync(join(root, 'public', m[1]!)), m[1]).toBe(true);
    const manifest = JSON.parse(readFileSync(join(root, 'public/manifest.webmanifest'), 'utf8')) as { icons: { src: string }[] };
    for (const icon of manifest.icons) expect(existsSync(join(root, 'public', icon.src)), icon.src).toBe(true);
  });
});
