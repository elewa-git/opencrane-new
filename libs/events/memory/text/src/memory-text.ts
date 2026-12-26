/** @file Check personal text before storing a memory or using a persona on a Computer. */
import { z } from 'zod';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/** Allow tabs and newlines in personal text while refusing other ASCII codes below 32. */
function hasRefusedControl(text: string): boolean {
  for (const character of text) {
    const code = character.charCodeAt(0);
    if (code < 32 && code !== 9 && code !== 10) {
      return true;
    }
  }
  return false;
}

/** Refuse empty input, text above the byte limit and text changed by a UTF-8 round trip. */
function validText(text: string): boolean {
  const encoded = encoder.encode(text);
  const bytes = encoded.byteLength;
  const decoded = decoder.decode(encoded);
  const refusedControl = hasRefusedControl(text);
  return bytes >= 1 && bytes <= 4096 && !refusedControl && decoded === text;
}

/** Check the shared text rules before processing personal answers, personas or saved facts. */
export const memoryTextSchema = z.string().refine(validText, 'Invalid memory text');
