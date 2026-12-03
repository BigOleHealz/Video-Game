import { describe, expect, it } from 'vitest';
import { isPreviewPath } from './preview';

describe('preview path', () => {
  it('matches /preview with or without a slash, and nothing else', () => {
    expect(isPreviewPath('/preview')).toBe(true);
    expect(isPreviewPath('/preview/')).toBe(true);
    expect(isPreviewPath('/')).toBe(false);
    expect(isPreviewPath('/previews')).toBe(false);
    expect(isPreviewPath('/preview/x')).toBe(false);
  });
});
