/** @file Resolve a private Service to an isolated test port without bypassing TLS checks. */
import dns from 'node:dns';
import type { LookupFunction } from 'node:net';

import { vi } from 'vitest';

/** Resolve the test Service locally while leaving the TLS certificate and host checks intact. */
export function localService()
{
  const queries: string[] = [];
  const resolver: { lookup: LookupFunction } = dns;
  /** Record the requested Service name and return loopback in the caller's expected shape. */
  const lookup: LookupFunction = function lookup(hostname, options, done)
  {
    queries.push(hostname);
    const address = '127.0.0.1';
    const family = 4;
    if (options.all)
    {
      const result = { address, family };
      done(null, [result]);
      return;
    }
    done(null, address, family);
  };
  const serviceLookup = vi.spyOn(resolver, 'lookup');
  serviceLookup.mockImplementation(lookup);
  return queries;
}
