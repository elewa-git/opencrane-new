/** @file Validate a tool server's address or image reference before it enters the event log. */
import { z } from 'zod';

const text = z.string();
const plainText = /^[^\s\\?#\p{Cc}]+$/u;
const unsafeAddress = 'locator must be a plain URL: no query string, no fragment, no whitespace';
const credentials = 'locator must not carry credentials (no "user:password@" in the URL)';
const noCredentials = '';
const addressText = text.regex(plainText, unsafeAddress);
const webProtocols = { protocol: /^https?$/, error: 'locator must be an http or https URL' };
const webAddress = z.url(webProtocols);
const addressWithoutCredentials = webAddress.refine(hasNoCredentials, credentials);

/** Check the parsed credentials even when extra slashes make them hard to spot in the input. */
function hasNoCredentials(value: string): boolean
{
  // Zod can still run this check after rejecting a malformed address.
  if (!URL.canParse(value))
    return false;

  const parsed = new URL(value);
  return parsed.username === noCredentials && parsed.password === noCredentials;
}

/** Reject query strings, fragments and ambiguous characters before the URL parser trims them. */
export const remoteLocatorSchema = addressText.pipe(addressWithoutCredentials);

const component = '[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*';
const registry = '(?:localhost|(?:[a-z0-9-]+\\.)+[a-z0-9-]+)(?::[0-9]{1,5})?';
const pinnedImage = new RegExp(`^${registry}(?:/${component})+@sha256:[0-9a-f]{64}$`);
const missingDigest =
  'locator must be an image pinned by digest, "<registry>/<repository>@sha256:<hex>"';

/** Require a registry and digest so that moving an image tag cannot change the reviewed code. */
export const hostedLocatorSchema = text.regex(pinnedImage, missingDigest);
