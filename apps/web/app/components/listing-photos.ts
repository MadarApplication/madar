import { listingChanged, PHOTO_SIDE } from '@madar/contracts';
import { ApiFailure, readAnswer, renewSession } from '../lib/api';

const send = (path: string, init?: RequestInit) =>
  fetch(`/api/v1${path}`, init).catch(() => {
    throw new ApiFailure('OFFLINE');
  });

/** The staff browser makes the small upright copy. The server strips it again before keeping it. */
async function smallCopy(documentId: string): Promise<Blob> {
  const path = `/documents/${documentId}/content`;
  let original = await send(path);
  if (await renewSession(original)) original = await send(path);
  // Refused: let the usual reading of an answer say why.
  if (!original.ok) await readAnswer(original, listingChanged);
  const picture = await createImageBitmap(await original.blob(), {
    imageOrientation: 'from-image',
  });
  const scale = Math.min(1, PHOTO_SIDE / Math.max(picture.width, picture.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const paint = canvas.getContext('2d');
  if (!paint) throw new ApiFailure('INTERNAL');
  paint.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ApiFailure('INTERNAL'))),
      'image/jpeg',
      0.82,
    ),
  );
}

export async function addPhoto(listingId: string, documentId: string) {
  const body = await smallCopy(documentId);
  const path = `/listings/${listingId}/photos?documentId=${documentId}`;
  const init = {
    method: 'POST',
    headers: { 'x-madar-client': 'web', 'content-type': 'image/jpeg' },
    body,
  };
  let response = await send(path, init);
  if (await renewSession(response)) response = await send(path, init);
  return readAnswer(response, listingChanged);
}
