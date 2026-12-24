/** @file Explain why an edit cannot be submitted as a new persona revision. */
import { maximumAnswerBytes } from '../onboarding.types';

const invalidText = 'Enter valid persona text.';

/** Explain the byte and character limits before a person saves their private text. */
export function personaEditError(value: string): string | null
{
  const encoded = new TextEncoder().encode(value);
  const bytes = encoded.byteLength;
  if (bytes === 0 || !value.trim())
    return 'Enter persona text before saving.';
  if (bytes > maximumAnswerBytes)
    return 'Keep it under 4 KiB.';
  if (new TextDecoder().decode(encoded) !== value)
    return invalidText;

  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 32 && code !== 9 && code !== 10) {
      return invalidText;
    }
  }
  return null;
}
