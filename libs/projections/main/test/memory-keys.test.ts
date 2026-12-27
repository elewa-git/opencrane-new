import { createCipheriv, createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { natsFixture } from '@opencrane/event-store/testing';
import { parseEventByType } from '@opencrane/events/parse';
import { memoryTextSchema } from '@opencrane/events-memory-text';
import {
  memoryKeys, memoryScopeId, memoryIdentity, memoryStoragePlaceholder, MemoryKeyStatus,
} from '../src/memory-keys.ts';

const identity = {
  silo: 'test', scopeKind: 'person' as const, ownerId: 'alice', memoryId: 'fact', revision: 1,
  scopeId: 'pending',
};
it('refuses C0 controls at writes while allowing tabs and newlines', function controls() {
  for (let code = 0; code < 32; code++) {
    const text = `Before${String.fromCharCode(code)}after`;
    const allowed = code === 9 || code === 10;
    expect(memoryTextSchema.safeParse(text).success, `control ${code}`).toBe(allowed);
  }
});

it('decrypts earlier control text and still parses its saved event', function oldControls() {
  function check(keys: ReturnType<typeof memoryKeys>, directory: string) {
    const current = currentIdentity();
    const keyId = keys.provision(current);
    const key = readFileSync(`${directory}/${keyId.slice(4)}`);
    const nonce = Buffer.alloc(12, 1);
    const cipher = createCipheriv('aes-256-gcm', key, nonce, { authTagLength: 16 });
    const fields = [current.silo, current.scopeId, current.scopeKind, current.ownerId,
      current.memoryId, current.revision];
    cipher.setAAD(Buffer.from(JSON.stringify(fields)));
    const text = 'Before\u0001after';
    const content = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    const bytes = Buffer.concat([nonce, cipher.getAuthTag(), content]);
    const encrypted = { ciphertext: bytes.toString('base64'), keyId };
    expect(parseEventByType(fixtureEvent(encrypted.ciphertext, keyId)).success).toBe(true);
    expect(keys.decrypt(current, encrypted)).toBe(text);
  }
  withKeys(check);
});
function currentIdentity() {
  return { ...identity, scopeId: memoryScopeId('test', 'person', 'alice') };
}
function fixtureEvent(ciphertext: string, keyId: string) {
  const current = currentIdentity();
  return {
    id: 'event', type: 'memory.written', commandId: 'command', source: 'test', silo: 'test',
    time: '2026-10-08T00:00:00Z', principal: { kind: 'human' as const, id: 'alice' },
    subject: `scope-${current.scopeId}`, correlation: {},
    data: { scopeId: current.scopeId, scopeKind: current.scopeKind, ownerId: current.ownerId,
      memoryId: current.memoryId, revision: 1, schemaVersion: 1, kind: 'fact', pinned: false,
      expiresAt: null, sources: [], dependsOn: [], ciphertext, keyId },
  };
}
function withKeys(test: (keys: ReturnType<typeof memoryKeys>, directory: string) => void) {
  const directory = mkdtempSync(join(tmpdir(), 'memory-keys-'));
  try {
    test(memoryKeys(directory), directory);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
function matchesSavedSize()
{
  function check(keys: ReturnType<typeof memoryKeys>)
  {
    const current = currentIdentity();
    const maximum = '🦀'.repeat(1024);
    const examples = ['a', 'é', '雪', '🦀', maximum];
    const preview = memoryStoragePlaceholder(maximum);
    const keyStatus = expect(keys.status(current));
    keyStatus.toBe(MemoryKeyStatus.Missing);
    const expectedId = 'key:' + '0'.repeat(64);
    const previewId = expect(preview.keyId);
    previewId.toBe(expectedId);
    keys.provision(current);
    for (const text of examples) {
      const placeholder = memoryStoragePlaceholder(text);
      const stored = keys.encrypt(current, text);
      const content = Buffer.from(placeholder.ciphertext, 'base64');
      const padding = Buffer.alloc(Buffer.byteLength(text) + 28);
      const previewBytes = expect(content);
      previewBytes.toEqual(padding);
      const sample = fixtureEvent(placeholder.ciphertext, placeholder.keyId);
      const actual = fixtureEvent(stored.ciphertext, stored.keyId);
      const expectedSize = Buffer.byteLength(JSON.stringify(actual));
      const previewSize = Buffer.byteLength(JSON.stringify(sample));
      const measured = expect(previewSize);
      measured.toBe(expectedSize);
    }
  }
  withKeys(check);
}
it('sizes a saved Memory event exactly before requesting a key', matchesSavedSize);

function limits() {
  function check(keys: ReturnType<typeof memoryKeys>) {
    const current = currentIdentity();
    keys.provision(current);
    const text = '🦀'.repeat(1024);
    const encrypted = keys.encrypt(current, text);
    expect(keys.decrypt(current, encrypted)).toBe(text);
    expect(encrypted.ciphertext.length).toBe(5500);
    const leadingBom = keys.encrypt(current, '\ufeffhello');
    expect(keys.decrypt(current, leadingBom)).toBe('\ufeffhello');
    function oversized() {
      keys.encrypt(current, `${text}a`);
    }
    function empty() {
      keys.encrypt(current, '');
    }
    function nul() {
      keys.encrypt(current, 'a\0b');
    }
    function surrogate() {
      keys.encrypt(current, '\ud800');
    }
    expect(oversized).toThrow();
    expect(empty).toThrow();
    expect(nul).toThrow();
    expect(surrogate).toThrow();
    const event = fixtureEvent(encrypted.ciphertext, encrypted.keyId);
    expect(parseEventByType(event).success).toBe(true);
    const source = { memberId: 'alice', commandId: 'source' };
    const dependency = { scopeId: current.scopeId, memoryId: 'parent', revision: 1 };
    const patches = [
      { sources: Array(9).fill(source) }, { dependsOn: Array(33).fill(dependency) },
      { ownerId: 'a'.repeat(201) }, { ownerId: 'é' }, { revision: 2 },
      { dependsOn: [{ ...dependency, revision: Number.MAX_SAFE_INTEGER + 1 }] },
      { expiresAt: event.time }, { schemaVersion: 2 },
    ];
    for (const patch of patches) {
      const invalid = { ...event, data: { ...event.data, ...patch } };
      expect(parseEventByType(invalid).success).toBe(false);
    }
    const eventBytes = Buffer.byteLength(JSON.stringify(event));
    const atLimit = { ...event, source: `test${'a'.repeat(16384 - eventBytes)}` };
    expect(parseEventByType(atLimit).success).toBe(true);
    const padded = { ...atLimit, source: `${atLimit.source}a` };
    expect(parseEventByType(padded).success).toBe(false);
    const foreign = { ...event, silo: 'other' };
    function wrongScope() {
      memoryIdentity(foreign);
    }
    expect(wrongScope).toThrow();
    const preference = { ...event, data: { ...event.data, scopeKind: 'group', kind: 'preference' } };
    expect(parseEventByType(preference).success).toBe(false);
  }
  withKeys(check);
}
it('enforces UTF-8 text and whole-event limits before storage', limits);

function isolation() {
  function check(keys: ReturnType<typeof memoryKeys>, directory: string) {
    const current = currentIdentity();
    keys.provision(current);
    const encrypted = keys.encrypt(current, 'Delivery instructions');
    const originalKey = readFileSync(join(directory, encrypted.keyId.slice(4)));
    const alternatives = [
      { ...current, memoryId: 'other' }, { ...current, revision: 2 },
      { ...current, ownerId: 'bob', scopeId: memoryScopeId('test', 'person', 'bob') },
      { ...current, silo: 'other', scopeId: memoryScopeId('other', 'person', 'alice') },
    ];
    for (const alternative of alternatives) {
      const keyId = keys.provision(alternative);
      // Use identical key bytes to prove that authenticated identity itself blocks the move.
      writeFileSync(join(directory, keyId.slice(4)), originalKey);
      function moved() {
        keys.decrypt(alternative, { ...encrypted, keyId });
      }
      expect(moved).toThrow();
    }
    expect(keys.provision(current)).toBe(encrypted.keyId);
    expect(keys.decrypt(current, encrypted)).toBe('Delivery instructions');
    expect(statSync(join(directory, encrypted.keyId.slice(4))).mode & 0o777).toBe(0o600);
  }
  withKeys(check);
}
it('authenticates silo, scope, fact and revision even with the same key bytes', isolation);

function destruction() {
  function check(keys: ReturnType<typeof memoryKeys>, directory: string) {
    const current = currentIdentity();
    const second = { ...current, revision: 2 };
    keys.provision(current);
    const encrypted = keys.encrypt(current, 'first');
    keys.provision(second);
    const neighbour = keys.encrypt(second, 'second');
    const abandoned = join(directory, `${encrypted.keyId.slice(4)}-pending`);
    writeFileSync(abandoned, readFileSync(join(directory, encrypted.keyId.slice(4))));
    keys.delete(current);
    function abandonedKey() {
      readFileSync(abandoned);
    }
    expect(abandonedKey).toThrow();
    keys.delete(current);
    const reopened = memoryKeys(directory);
    expect(reopened.decrypt(current, encrypted)).toBeNull();
    function resurrect() {
      reopened.provision(current);
    }
    expect(resurrect).toThrow('destroyed');
    const script = `import { memoryKeys } from '@opencrane/projections/memory-keys';
      memoryKeys(process.argv[1]).provision(JSON.parse(process.argv[2]));`;
    const restarted = spawnSync(process.execPath, [
      '--experimental-strip-types', '--input-type=module', '-e', script,
      directory, JSON.stringify(current),
    ], { encoding: 'utf8' });
    expect(restarted.status).toBe(1);
    expect(restarted.stderr).toContain('Memory key destroyed');
    expect(reopened.decrypt(second, neighbour)).toBe('second');
    expect(readFileSync(join(directory, encrypted.keyId.slice(4)))).toHaveLength(0);
    const absentDirectory = join(directory, 'absent');
    expect(keys.decrypt(second, neighbour)).toBe('second');
    function missingStore() {
      memoryKeys(absentDirectory).decrypt(current, encrypted);
    }
    expect(missingStore).toThrow();
    writeFileSync(absentDirectory, 'not a directory');
    function unavailable() {
      memoryKeys(absentDirectory).decrypt(current, encrypted);
    }
    expect(unavailable).toThrow();
  }
  withKeys(check);
}
it('keeps deletion permanent after restart and distinguishes missing keys from store errors', destruction);

async function replay() {
  const nats = await natsFixture();
  const directory = mkdtempSync(join(tmpdir(), 'memory-replay-'));
  try {
    const keys = memoryKeys(directory);
    const current = currentIdentity();
    keys.provision(current);
    const encrypted = keys.encrypt(current, '日本語 deliveries');
    const event = fixtureEvent(encrypted.ciphertext, encrypted.keyId);
    expect((await nats.store.append({ event, expectedSequence: 0 })).status).toBe('appended');
    const oversized = { ...event, source: 'a'.repeat(16384) };
    expect((await nats.store.append({ event: oversized, expectedSequence: 1 })).status)
      .toBe('rejected');
    expect(await nats.reader.head()).toBe(1);
    keys.delete(current);
    const stored = [];
    for await (const row of nats.reader.readStream(event.subject)) {
      stored.push(row.event);
      expect(memoryIdentity(row.event)).toEqual(current);
      expect(keys.decrypt(current, encrypted)).toBeNull();
    }
    expect(stored).toHaveLength(1);
    expect(readFileSync(join(directory, encrypted.keyId.slice(4)))).toHaveLength(0);
    const legacy = { ...event, data: { scopeId: 'unknown', memoryId: 'fact', ...encrypted } };
    expect(parseEventByType(legacy).success).toBe(true);
    expect(memoryIdentity(legacy)).toBeNull();
    const legacyAppend = await nats.store.append({ event: legacy, expectedSequence: 1 });
    expect(legacyAppend.status).toBe('rejected');
    const historical = { ...legacy, id: 'legacy', commandId: 'legacy', subject: 'scope-unknown' };
    await nats.seed([historical]);
    for await (const row of nats.reader.readStream(historical.subject)) {
      expect(memoryIdentity(row.event)).toBeNull();
    }
  } finally {
    await nats.close();
    rmSync(directory, { recursive: true, force: true });
  }
}
it('replays encrypted NATS events without provisioning and quarantines legacy ownership', replay);

function subjectMismatch() {
  const event = fixtureEvent('A'.repeat(40), 'key:' + 'a'.repeat(64));
  expect(parseEventByType(event).success).toBe(true);
  const invalid = { ...event, subject: 'scope-other' };
  expect(parseEventByType(invalid).success).toBe(false);
}
it('a memory subject must match its scope', subjectMismatch);

function foreignDependency() {
  const event = fixtureEvent('A'.repeat(40), 'key:' + 'a'.repeat(64));
  expect(parseEventByType(event).success).toBe(true);
  const dependency = { scopeId: 'b'.repeat(64), memoryId: 'parent', revision: 1 };
  const data = { ...event.data, dependsOn: [dependency] };
  const invalid = { ...event, data };
  expect(parseEventByType(invalid).success).toBe(false);
}
it('memory dependencies stay in their scope', foreignDependency);

function eventIdFormat() {
  const event = fixtureEvent('A'.repeat(40), 'key:' + 'a'.repeat(64));
  expect(parseEventByType(event).success).toBe(true);
  const invalid = { ...event, id: 'event:invalid' };
  expect(parseEventByType(invalid).success).toBe(false);
}
it('memory event ids use the allowed format', eventIdFormat);

function commandIdFormat() {
  const event = fixtureEvent('A'.repeat(40), 'key:' + 'a'.repeat(64));
  expect(parseEventByType(event).success).toBe(true);
  const invalid = { ...event, commandId: 'command:invalid' };
  expect(parseEventByType(invalid).success).toBe(false);
}
it('memory command ids use the allowed format', commandIdFormat);

function principalIdFormat() {
  const event = fixtureEvent('A'.repeat(40), 'key:' + 'a'.repeat(64));
  expect(parseEventByType(event).success).toBe(true);
  const principal = { kind: 'human' as const, id: 'member:invalid' };
  const invalid = { ...event, principal };
  expect(parseEventByType(invalid).success).toBe(false);
}
it('memory principal ids use the allowed format', principalIdFormat);

function missingPrincipal() {
  const event = fixtureEvent('A'.repeat(40), 'key:' + 'a'.repeat(64));
  expect(parseEventByType(event).success).toBe(true);
  const { principal: removedPrincipal, ...invalid } = event;
  expect(removedPrincipal.id).toBe('alice');
  expect(parseEventByType(invalid).success).toBe(false);
}
it('memory events require a principal', missingPrincipal);

function ciphertextLimit() {
  const event = fixtureEvent('A'.repeat(40), 'key:' + 'a'.repeat(64));
  expect(parseEventByType(event).success).toBe(true);
  const data = { ...event.data, ciphertext: 'A'.repeat(5504) };
  const invalid = { ...event, data };
  expect(parseEventByType(invalid).success).toBe(false);
}
it('memory ciphertext cannot exceed 5500 characters', ciphertextLimit);

function mismatchedKeyId() {
  function check(keys: ReturnType<typeof memoryKeys>) {
    const current = currentIdentity();
    keys.provision(current);
    const encrypted = keys.encrypt(current, 'Delivery instructions');
    const altered = { ...encrypted, keyId: `key:${'b'.repeat(64)}` };
    function decrypt() {
      keys.decrypt(current, altered);
    }
    expect(decrypt).toThrow('Memory key identity mismatch');
  }
  withKeys(check);
}
it('decrypt refuses a different key id', mismatchedKeyId);

function damagedKeyFile() {
  function check(keys: ReturnType<typeof memoryKeys>, directory: string) {
    const current = currentIdentity();
    const keyId = keys.provision(current);
    const path = join(directory, keyId.slice(4));
    writeFileSync(path, Buffer.alloc(31));
    function provision() {
      keys.provision(current);
    }
    expect(provision).toThrow('Memory key store damaged');
    expect(readFileSync(path)).toHaveLength(31);
  }
  withKeys(check);
}
it('a damaged key file stops provision', damagedKeyFile);

function checkAlteredByte(offset: number) {
  function check(keys: ReturnType<typeof memoryKeys>) {
    const current = currentIdentity();
    keys.provision(current);
    const encrypted = keys.encrypt(current, 'Delivery instructions');
    const bytes = Buffer.from(encrypted.ciphertext, 'base64');
    const originalByte = bytes[offset];
    if (originalByte === undefined) {
      throw new Error('Test byte is missing');
    }
    bytes[offset] = originalByte ^ 1;
    const altered = { ...encrypted, ciphertext: bytes.toString('base64') };
    function decrypt() {
      keys.decrypt(current, altered);
    }
    expect(decrypt).toThrow();
    expect(keys.decrypt(current, encrypted)).toBe('Delivery instructions');
  }
  withKeys(check);
}
function flippedCiphertextBit() {
  checkAlteredByte(28);
}
it('decrypt refuses a flipped ciphertext bit', flippedCiphertextBit);

function flippedTagBit() {
  checkAlteredByte(12);
}
it('decrypt refuses a flipped tag bit', flippedTagBit);

function scopeKindMismatch() {
  function check(keys: ReturnType<typeof memoryKeys>) {
    const current = currentIdentity();
    const keyId = keys.provision(current);
    const encrypted = keys.encrypt(current, 'Delivery instructions');
    const altered = { ...current, scopeKind: 'group' as const };
    function provision() {
      keys.provision(altered);
    }
    function encrypt() {
      keys.encrypt(altered, 'Delivery instructions');
    }
    function decrypt() {
      keys.decrypt(altered, encrypted);
    }
    function remove() {
      keys.delete(altered);
    }
    expect(provision).toThrow('Memory scope identity mismatch');
    expect(encrypt).toThrow('Memory scope identity mismatch');
    expect(decrypt).toThrow('Memory scope identity mismatch');
    expect(remove).toThrow('Memory scope identity mismatch');
    expect(keys.provision(current)).toBe(keyId);
    expect(keys.decrypt(current, encrypted)).toBe('Delivery instructions');
  }
  withKeys(check);
}
it('changing only scopeKind refuses key operations', scopeKindMismatch);

function neverProvisionedKey() {
  function check(keys: ReturnType<typeof memoryKeys>, directory: string) {
    const current = currentIdentity();
    keys.provision(current);
    const encrypted = keys.encrypt(current, 'Delivery instructions');
    const emptyDirectory = join(directory, 'empty');
    mkdirSync(emptyDirectory, { mode: 0o700 });
    const emptyKeys = memoryKeys(emptyDirectory);
    function decrypt() {
      emptyKeys.decrypt(current, encrypted);
    }
    function encrypt() {
      emptyKeys.encrypt(current, 'Delivery instructions');
    }
    expect(decrypt).toThrow('Memory key store unavailable');
    expect(encrypt).toThrow('Memory key store unavailable');
  }
  withKeys(check);
}
it('a never provisioned key is a store error', neverProvisionedKey);

function wrongDirectoryMode() {
  function check(_keys: ReturnType<typeof memoryKeys>, directory: string) {
    chmodSync(directory, 0o755);
    function openStore() {
      memoryKeys(directory);
    }
    expect(openStore).toThrow('Memory key store requires mode 0700');
  }
  withKeys(check);
}
it('a key store with the wrong mode is refused', wrongDirectoryMode);

function missingDirectoryProvision() {
  function check(_keys: ReturnType<typeof memoryKeys>, directory: string) {
    const absent = join(directory, 'absent');
    function provision() {
      const store = memoryKeys(absent);
      store.provision(currentIdentity());
    }
    expect(provision).toThrow('Memory key store unavailable');
    expect(existsSync(absent)).toBe(false);
  }
  withKeys(check);
}
it('provision never creates a missing key store', missingDirectoryProvision);

function lostDirectoryProvision() {
  function check(keys: ReturnType<typeof memoryKeys>, directory: string) {
    rmSync(directory, { recursive: true });
    function provision() {
      keys.provision(currentIdentity());
    }
    expect(provision).toThrow('Memory key store unavailable');
    expect(existsSync(directory)).toBe(false);
  }
  withKeys(check);
}
it('an opened key store cannot recreate a lost volume', lostDirectoryProvision);

async function wrongDerivedScopeAppend() {
  const fixture = await natsFixture();
  try {
    const event = fixtureEvent('A'.repeat(40), derivedKeyId());
    const changes = [
      { data: { ...event.data, ownerId: 'bob' } },
      { data: { ...event.data, scopeKind: 'group' } },
      { silo: 'other' },
    ];
    for (const change of changes) {
      const invalid = { ...event, ...change };
      const result = await fixture.store.append({ event: invalid, expectedSequence: 0 });
      expect(result).toEqual({ status: 'rejected', reason: 'invalid_event' });
    }
    expect(await fixture.reader.head()).toBe(0);
    const result = await fixture.store.append({ event, expectedSequence: 0 });
    expect(result.status).toBe('appended');
  } finally {
    await fixture.close();
  }
}
it('append refuses wrongly derived memory scopes', wrongDerivedScopeAppend);

function ciphertextByteLimits() {
  function check(keys: ReturnType<typeof memoryKeys>) {
    const current = currentIdentity();
    const keyId = keys.provision(current);
    for (const length of [28, 4125]) {
      const bytes = Buffer.alloc(length);
      const encrypted = { ciphertext: bytes.toString('base64'), keyId };
      function decrypt() {
        keys.decrypt(current, encrypted);
      }
      expect(decrypt).toThrow('Invalid memory ciphertext size');
    }
  }
  withKeys(check);
}
it('decrypt checks the encrypted byte limits', ciphertextByteLimits);

function derivedKeyId() {
  const current = currentIdentity();
  const fields = [current.silo, current.scopeId, current.scopeKind, current.ownerId,
    current.memoryId, current.revision];
  const hash = createHash('sha256');
  hash.update(JSON.stringify(fields));
  return `key:${hash.digest('hex')}`;
}

async function invalidMemoryAppend(kind: string) {
  const fixture = await natsFixture();
  try {
    const original = fixtureEvent('A'.repeat(40), derivedKeyId());
    const dependency = { scopeId: original.data.scopeId, memoryId: 'parent', revision: 1 };
    let data: Record<string, unknown> = { ...original.data };
    if (kind === 'dependencies') {
      data = { ...data, dependsOn: [dependency, dependency] };
    } else {
      data = { ...data, keyId: `key:${'b'.repeat(64)}` };
    }
    const invalid = { ...original, data };
    const result = await fixture.store.append({ event: invalid, expectedSequence: 0 });
    expect(result).toEqual({ status: 'rejected', reason: 'invalid_event' });
    expect(await fixture.reader.head()).toBe(0);
    const laterDependency = { ...dependency, revision: 2 };
    const dataWithDependencies = { ...original.data,
      dependsOn: [dependency, laterDependency] };
    const valid = { ...original, data: dataWithDependencies };
    expect((await fixture.store.append({ event: valid, expectedSequence: 0 })).status)
      .toBe('appended');
  } finally {
    await fixture.close();
  }
}
it.each(['dependencies', 'key'])('append refuses invalid memory %s', invalidMemoryAppend);
