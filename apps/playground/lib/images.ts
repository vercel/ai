import type { FileUIPart } from 'ai';

/** Images per prompt. */
export const MAX_IMAGES = 4;

export const ACCEPTED_IMAGE_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
];

// Providers scale larger images down anyway. 1568 pixels is the largest
// size that Anthropic uses without scaling.
const MAX_SIDE_PX = 1568;

/**
 * Vercel Functions accept request bodies of up to 4.5 MB, and each request
 * has the whole conversation, with its images as data URLs. This leaves room
 * for the text.
 */
export const MAX_REQUEST_BYTES = 4 * 1024 * 1024;

/**
 * Turns an image into a prompt part with a data URL. The image is scaled
 * down and encoded as JPEG, so that a conversation with a few images still
 * fits into a request. The app cannot store files, so the image is sent
 * with each request.
 */
export async function toImagePart(file: File): Promise<FileUIPart> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(
    1,
    MAX_SIDE_PX / Math.max(bitmap.width, bitmap.height),
  );

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);

  const context = canvas.getContext('2d');
  if (!context) throw new Error('Could not read the image.');

  // JPEG has no transparency, so transparent pixels become white.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  return {
    type: 'file',
    mediaType: 'image/jpeg',
    filename: file.name,
    url: canvas.toDataURL('image/jpeg', 0.85),
  };
}

/** Whether a part is an image that the user attached. */
export function isImagePart(part: { type: string }): part is FileUIPart {
  return (
    part.type === 'file' &&
    (part as FileUIPart).mediaType.startsWith('image/') &&
    // Only data URLs, which do not load anything from the network.
    (part as FileUIPart).url.startsWith('data:image/')
  );
}

/**
 * Whether a part is an image that the composer attached: one of the accepted
 * image types, inlined as a data URL by `toImagePart()`.
 */
export function isAttachedImagePart(part: { type: string }): boolean {
  return isImagePart(part) && ACCEPTED_IMAGE_TYPES.includes(part.mediaType);
}

/**
 * Whether a part is a file that is inlined in the message. The chat route
 * sends inline files to a model as they are, but it would download any other
 * URL, so that a crafted request could make it load a file from the network.
 */
export function isInlineFilePart(part: { type: string }): boolean {
  return (
    (part.type === 'file' || part.type === 'reasoning-file') &&
    (part as FileUIPart).url.startsWith('data:')
  );
}
