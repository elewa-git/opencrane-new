/**
 * @file Decide which addresses a provider may send the member's browser back to.
 */
import { remoteEndpoint } from '@opencrane/isolation-network-addresses';

/** Accept loopback HTTP only for a local browser callback, never a provider request. */
export function oauthRedirectUri(value: string) {
  const url = new URL(value);
  if (url.protocol === 'http:' && url.hostname === '127.0.0.1' && url.port &&
      !url.username && !url.password && !url.search && !url.hash && url.href === value) {
    return value;
  }
  if (remoteEndpoint(value).href !== value) {
    throw new Error('OAuth redirect refused');
  }
  return value;
}
