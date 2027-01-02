/** @file Pin the difference between a missing key and a deliberately forgotten revision. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { it } from 'vitest';

import { memoryRevisionIdentitySchema, type MemoryIdentity } from '@opencrane/events-memory-records';
import { memoryKeys, memoryScopeId } from '@opencrane/projections-memory-key-custody';

import { checkMemoryReferences } from '../src/memory-lineage.ts';
import type { MemoryReferenceFact } from '../src/memory-lineage.types.ts';

const owner = 'alex';
const silo = 'test';
const scopeKind = memoryRevisionIdentitySchema.shape.scopeKind.enum.person;
const identity: MemoryIdentity = {
  silo,
  scopeKind,
  ownerId: owner,
  memoryId: 'address',
  revision: 1,
  scopeId: memoryScopeId(silo, scopeKind, owner),
};

/** Read one projected fact with no prior revisions or supporting facts. */
function lookup(memoryId: string): MemoryReferenceFact | undefined
{
  if (memoryId !== identity.memoryId)
    return undefined;
  return { identity, expiresAt: null, dependencies: [] };
}

/** Observe the same revision through key creation and irreversible removal. */
function checkStatuses()
{
  const location = join(tmpdir(), 'memory-status-');
  const directory = mkdtempSync(location);
  try {
    const keys = memoryKeys(directory);
    const references = checkMemoryReferences(lookup, identity.scopeId, keys);

    /** Check the live key state on every request for this same revision. */
    function current()
    {
      return references.current(identity);
    }

    assert.equal(keys.status(identity), 'missing');
    assert.throws(current, /Memory custody unavailable/u);
    keys.provision(identity);
    assert.equal(keys.status(identity), 'available');
    assert.equal(current(), 'current');
    keys.delete(identity);
    assert.equal(keys.status(identity), 'destroyed');
    assert.equal(current(), 'erased');
  } finally {
    const cleanup = { recursive: true, force: true };
    rmSync(directory, cleanup);
  }
}

it('distinguishes missing custody from a destroyed key on each revision check', checkStatuses);
