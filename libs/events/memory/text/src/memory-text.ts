/** @file Check personal text before storing a memory or using a persona on a Computer. */
import { z } from 'zod';

const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
const maximumTextBytes = 4096;
const firstPrintableCode = 32;
const tab = 9;
const lineFeed = 10;

/** Allow tabs and line feeds in personal text while refusing other ASCII codes below 32. */
function hasRefusedControl(text: string): boolean
{
  for (const character of text) {
    const code = character.charCodeAt(0);
    if (code < firstPrintableCode && code !== tab && code !== lineFeed)
      return true;
  }
  return false;
}

/** Refuse empty input, oversized text and text changed by a UTF-8 round trip. */
function validText(text: string): boolean
{
  const encoded = encoder.encode(text);
  const bytes = encoded.byteLength;
  const decoded = decoder.decode(encoded);
  const refusedControl = hasRefusedControl(text);
  return bytes >= 1 && bytes <= maximumTextBytes && !refusedControl && decoded === text;
}

const personalText = z.string();

/** Check the shared text rules before processing personal answers, personas or saved facts. */
export const memoryTextSchema = personalText.refine(validText, 'Invalid memory text');
