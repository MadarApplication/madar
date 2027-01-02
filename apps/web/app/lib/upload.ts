import {
  DOCUMENT_MAX_BYTES,
  DOCUMENT_TYPES,
  documentView,
  type DocumentView,
  type OWNER_UPLOAD_KINDS,
  ownerUpload,
  type UploadQuery,
} from '@madar/contracts';
import { ApiFailure, readAnswer, renewSession } from './api';

/** `fetch` cannot tell how much of a file has left, so this is the one place without it. */
async function send(
  path: string,
  file: File,
  onProgress: (sent: number) => void,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  return new Promise<Response>((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', `/api/v1${path}`);
    request.setRequestHeader('x-madar-client', 'web');
    request.setRequestHeader('content-type', file.type || 'application/octet-stream');
    request.upload.onprogress = (event) => onProgress(event.loaded / (event.total || file.size));
    request.onload = () => resolve(new Response(request.responseText, { status: request.status }));
    request.onerror = () => reject(new ApiFailure('OFFLINE'));
    request.onabort = () => reject(signal.reason as Error);
    signal.addEventListener('abort', () => request.abort(), { once: true });
    request.send(file);
  });
}

/** What can be known before a large file is sent for nothing. The API checks the content itself. */
function refuseEarly(file: File) {
  if (file.size > DOCUMENT_MAX_BYTES) throw new ApiFailure('FILE_TOO_LARGE');
  if (file.type && !(file.type in DOCUMENT_TYPES)) throw new ApiFailure('FILE_TYPE_REJECTED');
}

/** Sends one file. It comes back closed: nobody can open it before `finalize` has scanned it. */
export async function uploadDocument(
  target: UploadQuery,
  file: File,
  onProgress: (sent: number) => void,
  signal: AbortSignal,
): Promise<DocumentView> {
  refuseEarly(file);
  const { replaces, ...paper } = target;
  const query = new URLSearchParams({ ...paper, ...(replaces && { replaces }) });
  const path = `/documents/uploads?${query}`;
  let response = await send(path, file, onProgress, signal);
  if (await renewSession(response)) response = await send(path, file, onProgress, signal);
  return readAnswer(response, documentView);
}

/** A file that an owner sends to their own property. It answers with how the file stands. */
export async function uploadOwnerFile(
  propertyId: string,
  kind: (typeof OWNER_UPLOAD_KINDS)[number],
  file: File,
) {
  refuseEarly(file);
  const path = `/owner/properties/${propertyId}/uploads?kind=${kind}`;
  const signal = new AbortController().signal;
  const once = () => send(path, file, () => undefined, signal);
  let response = await once();
  if (await renewSession(response)) response = await once();
  return readAnswer(response, ownerUpload);
}
