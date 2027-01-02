/**
 * @file Split memory text into the words that a search can match.
 *
 * Saving a fact and searching for it both use these rules, so they cannot disagree about where a
 * word starts or ends.
 */

/** Keep hyphenated identifiers together when searching and split them for prefix matching. */
const identifierSeparator = '-';

/** Give the index and query the same words and keep each hyphenated identifier whole. */
export function memorySearchTerms(text: string): string[]
{
  const normalised = text.normalize('NFC');
  const lower = normalised.toLocaleLowerCase('und');
  const wordPattern = /[\p{L}\p{M}\p{N}]+/gu;
  const groups: string[] = [];
  let previousEnd = 0;
  for (const match of lower.matchAll(wordPattern)) {
    const word = match[0];
    const previous = groups.at(-1);
    if (previous !== undefined && lower.slice(previousEnd, match.index) === identifierSeparator) {
      groups[groups.length - 1] = `${previous}${identifierSeparator}${word}`;
    } else {
      groups.push(word);
    }
    previousEnd = match.index + word.length;
  }
  return groups;
}

/** Index words for prefix matching and keep complete identifiers for exact matching. */
export function indexTerms(text: string | null)
{
  if (text === null)
    return { words: null, identifiers: null };
  const terms = memorySearchTerms(text);
  const words: string[] = [];
  const identifiers: string[] = [];
  for (const term of terms) {
    const parts = term.split(identifierSeparator);
    words.push(...parts);
    // PostgreSQL cannot store a lexeme over 2046 bytes. A query is much shorter.
    if (parts.length > 1 && Buffer.byteLength(term) <= 2046)
      identifiers.push(term);
  }
  return { words: words.join(' '), identifiers };
}
