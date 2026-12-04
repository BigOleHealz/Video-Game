/**
 * Copies what a canvas shows right now into a PNG. Called in the same task as the render: a WebGPU or WebGL canvas
 * without preserveDrawingBuffer (which would cost every frame) is cleared once its frame is presented, so the copy is
 * made first, on a 2D canvas, and only the encoding waits.
 */
export function grabFrame(source: HTMLCanvasElement): Promise<Blob | null> {
  const copy = document.createElement('canvas');
  copy.width = source.width;
  copy.height = source.height;
  const ctx = copy.getContext('2d');
  if (!ctx || copy.width === 0 || copy.height === 0) return Promise.resolve(null);
  ctx.drawImage(source, 0, 0);
  return new Promise((resolve) => copy.toBlob((blob) => resolve(blob), 'image/png'));
}
