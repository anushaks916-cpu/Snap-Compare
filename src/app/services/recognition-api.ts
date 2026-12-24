import { Injectable } from '@angular/core';
import { Recognition } from '../models/recognition';
import { recognitionPhoto } from './photo';

@Injectable({ providedIn: 'root' })
export class RecognitionApi {
  async identify(image: string, signal: AbortSignal): Promise<Recognition> {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(
      await recognitionPhoto(image),
    );
    if (!match) throw new Error('We could not read this image. Please choose another.');
    let response: Response;
    try {
      response = await fetch('/api/products/recognize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mimeType: match[1], data: match[2] }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(35_000)]),
      });
    } catch {
      throw new Error('Image recognition could not connect. Try again or enter details manually.');
    }
    const body = await response.json().catch(() => null);
    if (!response.ok)
      throw new Error(
        body?.error?.message || 'Image recognition is unavailable. Enter details manually.',
      );
    if (
      !body ||
      !['identified', 'partial', 'unidentified'].includes(body.status) ||
      typeof body.name !== 'string' ||
      !Array.isArray(body.specs)
    )
      throw new Error('Recognition returned incomplete details. Enter them manually.');
    return body as Recognition;
  }
}
