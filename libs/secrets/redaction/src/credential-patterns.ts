/**
 * @file Detect a credential inside text, even when it was encoded or only partly copied.
 *
 * Services check replies and output with this before passing them on.
 */

/** Include common encodings and copied fragments when checking for private text. */
export function credentialPatterns(material: string | undefined): string[] {
  if (material === undefined) {
    return [];
  }
  const patterns = new Set<string>();
  for (const value of [material, `Bearer ${material}`]) {
    patterns.add(value);
    const bytes = Buffer.from(value);
    const base64 = bytes.toString('base64');
    patterns.add(base64);
    const base64Url = bytes.toString('base64url');
    patterns.add(base64Url);
  }
  // Check eight-character pieces because every longer copied part contains one.
  for (let index = 0; index <= material.length - 8; index += 1) {
    patterns.add(material.slice(index, index + 8));
  }
  return [...patterns];
}

/** Detect a credential or fragment embedded in a longer value. */
function containsCredentialPattern(value: string, patterns: string[]): boolean {
  for (const pattern of patterns) {
    if (value.includes(pattern)) {
      return true;
    }
  }
  return false;
}

/** Preserve malformed text when an escape cannot be decoded. */
function decodeUrlEscape(match: string): string {
  try {
    return decodeURIComponent(match);
  } catch {
    return match;
  }
}

/** Decode valid parts of a reply even when other escapes are invalid. */
function decodeUrlEscapes(value: string): string {
  // Decode valid runs even when another part of the reply has a bad percent escape.
  return value.replace(/(?:%[0-9a-f]{2})+/giu, decodeUrlEscape);
}

/** Check encoded portions of a reply for private text. */
function containsEncodedCredential(value: string, patterns: string[]): boolean {
  const encodedRuns = value.match(/[A-Za-z0-9+/_-]{8,}={0,2}/gu);
  if (encodedRuns === null) {
    return false;
  }
  for (const encoded of encodedRuns) {
    const decodedBytes = Buffer.from(encoded, 'base64url');
    const decoded = decodedBytes.toString('utf8');
    if (containsCredentialPattern(decoded, patterns)) {
      return true;
    }
  }
  return false;
}

/** Check each layer of URL encoding for copied credential text. */
export function containsCredentialText(value: string, patterns: string[]): boolean {
  let candidate = value;
  while (true) {
    if (containsCredentialPattern(candidate, patterns) ||
        containsEncodedCredential(candidate, patterns)) {
      return true;
    }
    const decoded = decodeUrlEscapes(candidate);
    if (decoded === candidate) {
      return false;
    }
    candidate = decoded;
  }
}

