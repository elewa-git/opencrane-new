/** @file Recognise fields that may hold credentials while keeping usage counts and references. */
import type { LogValue } from './sanitize.types.ts';

/** Hide these endings even when the field name has a prefix such as proxy-. */
const sensitiveEndings = ['authorization', 'cookie', 'cookies'];

/** Match these parts of a name after ignoring case, hyphens and underscores. */
const sensitiveParts = [
  'secret', 'password', 'passwd', 'token', 'apikey', 'masterkey',
  'providerkey', 'privatekey', 'databaseurl', 'connectionstring',
];

/** Keep a final word that identifies a reference, label or count. */
const referenceWords = new Set(['ref', 'id', 'name', 'count', 'type']);

/** The plural form can identify a numeric usage count. */
const usageSuffix = 'tokens';

/** Ignore empty words from adjacent separators or punctuation at either end. */
function nonEmpty(word: string): boolean
{
  return word.length > 0;
}

/** Compare complete words without changing where the original capitals split the name. */
function lowerCase(word: string): string
{
  return word.toLowerCase();
}

/** Split camel case, acronyms and punctuation before checking the final word. */
function splitWords(name: string): string[]
{
  const camelCase = name.replace(/([a-z\d])([A-Z])/gu, '$1 $2');
  const acronyms = camelCase.replace(/([A-Z]+)([A-Z][a-z])/gu, '$1 $2');
  const parts = acronyms.split(/[^A-Za-z\d]+/u);
  const words = parts.filter(nonEmpty);
  return words.map(lowerCase);
}

/** Identify credential names that still need the reference and usage checks. */
function containsSensitivePart(name: string): boolean
{
  for (const part of sensitiveParts)
  {
    if (name.includes(part))
      return true;
  }
  return false;
}

/**
 * Decide whether the service logger should hide this field.
 * Keep a numeric token count for budget logs. A string or list under the
 * same name can hold credentials and must still be hidden.
 */
export function isSensitiveFieldName(name: string, value?: LogValue): boolean
{
  const lower = name.toLowerCase();
  const flat = lower.replace(/[-_]/gu, '');
  for (const ending of sensitiveEndings)
  {
    if (flat.endsWith(ending))
      return true;
  }

  if (!containsSensitivePart(flat))
    return false;
  if (typeof value === 'number' && flat.endsWith(usageSuffix))
    return false;

  const words = splitWords(name);
  const last = words.at(-1);
  if (last === undefined)
    return true;
  return !referenceWords.has(last);
}
