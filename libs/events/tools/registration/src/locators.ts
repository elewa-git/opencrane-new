/** @file Check the saved addresses and image references for registered tool servers. */
import { z } from 'zod';

// An MCP server is registered as a URL or as an image (plan.md, "Installing
// an MCP server"), and `locator` means something different for each, so the
// Use a separate shape for each `kind`, because each locator means something different.
// Keep connection credentials in the secret store and refer to them with `secretRef`.
//
// A remote locator is a plain http(s) URL: a scheme other than http or https
// (`file:`, `javascript:`) is out; no username or password, checked on the
// URL as the standard parser reads it (which also accepts spellings such as
// "https:///admin:pass@host"); and no query string or fragment at all, since
// a secret hides in an innocent-looking name ("?api%5Fkey=", "#access_token=")
// and the server's address is the path. Whitespace, control characters and
// backslashes are out too: parsers read them differently or quietly strip
// them. That text check runs first, on the input as it arrived, because
// `z.url()` trims it and strips tabs and newlines from the value it passes on.
//
// `URL` exists in Node and every browser, but this shared library loads
// neither type library, so only the part used here is declared.
declare const URL: {
  canParse(input: string): boolean;
  new (input: string): { readonly username: string; readonly password: string };
};
const PLAIN_URL_TEXT_PATTERN = /^[^\s\\?#\p{Cc}]+$/u;
/** Check the original address text before the URL parser can trim it. */
export const remoteLocatorSchema = z
  .string()
  .regex(PLAIN_URL_TEXT_PATTERN, 'locator must be a plain URL: no query string, no fragment, no whitespace')
  .pipe(
    z
      .url({ protocol: /^https?$/, error: 'locator must be an http or https URL' })
      .refine((value) => {
        // A refinement still runs after a bad URL, and `new URL` throws on one.
        if (!URL.canParse(value)) {
          return false;
        }
        const parsed = new URL(value);
        return parsed.username === '' && parsed.password === '';
      }, 'locator must not carry credentials (no "user:password@" in the URL)'),
  );

// A hosted locator is an image pinned by digest, "<registry>/<repository>@
// sha256:<64 hex>". A tag such as ":latest" can be moved to other code after
// the image was scanned and signed; a digest cannot. The registry is always
// named (a host with a dot, or localhost, and an optional port), so nothing
// depends on a default registry. Lower case only, as repositories are.
const IMAGE_COMPONENT = '[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*';
const IMAGE_REGISTRY = '(?:localhost|(?:[a-z0-9-]+\\.)+[a-z0-9-]+)(?::[0-9]{1,5})?';
const HOSTED_IMAGE_PATTERN = new RegExp(`^${IMAGE_REGISTRY}(?:/${IMAGE_COMPONENT})+@sha256:[0-9a-f]{64}$`);
/** Require a registry and an image digest so the checked image cannot change under a tag. */
export const hostedLocatorSchema = z
  .string()
  .regex(HOSTED_IMAGE_PATTERN, 'locator must be an image pinned by digest, "<registry>/<repository>@sha256:<hex>"');
