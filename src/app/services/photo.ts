/** Draws a photo on a canvas, scaled down so its longest side is at most `longestSide` pixels. */
export async function photoCanvas(source: string, longestSide: number): Promise<HTMLCanvasElement> {
  const image = new Image();
  image.src = source;
  await image.decode();
  const scale = Math.min(1, longestSide / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * scale));
  canvas.height = Math.max(1, Math.round(image.height * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser could not prepare the photo.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

const SMALL_PHOTO_LENGTH = 700_000; // About 500 KB once decoded from base64.
/** Shrinks a large photo for product recognition. Falls back to the original if that fails. */
export async function recognitionPhoto(source: string): Promise<string> {
  if (source.length <= SMALL_PHOTO_LENGTH) return source;
  try {
    const smaller = (await photoCanvas(source, 1600)).toDataURL('image/jpeg', 0.85);
    return smaller.startsWith('data:image/jpeg;base64,') && smaller.length < source.length
      ? smaller
      : source;
  } catch {
    return source;
  }
}
