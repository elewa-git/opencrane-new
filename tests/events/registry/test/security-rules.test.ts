/** @file Check privacy rules against every registered payload and deliberately broken schemas. */
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { assert, describe, it } from 'vitest';
import { z } from 'zod';
import { eventRegistry } from '@opencrane/events/registry';
import { declaredProperties, definitionFor, schemaFields, withField } from './record.ts';

type Payload = (typeof eventRegistry)[number]['example'];
const commandRan = 'agent.command_ran';
const approval = 'tool.approval_requested';
const memoryWritten = 'memory.written';
const surveySaved = 'onboarding.survey_step_saved';
const connectionRefreshed = 'connection.refreshed';
const messageCompleted = 'agent.message_completed';
const ceilingSet = 'budget.ceiling_set';
const objectFields = z.record(z.string(), z.json());

/** Patch the actual encrypted field and leave the other parts of the example valid. */
function patchedExample(type: string, example: Payload, patch: Payload): Payload
{
  const encrypted = 'ciphertext' in patch || 'keyId' in patch;
  if (type === commandRan && encrypted) {
    const view = { ciphertext: 'ZmFrZS1jaXBoZXJ0ZXh0', keyId: 'key:1', ...patch };
    return { ...example, view };
  }
  if (type === surveySaved && typeof patch['ciphertext'] === 'string') {
    const hash = createHash('sha256');
    hash.update(Buffer.from(patch['ciphertext'], 'base64'));
    return { ...example, ...patch, ciphertextDigest: hash.digest('hex') };
  }
  if (type.startsWith('routine.') && encrypted) {
    const definition = objectFields.parse(example['definition']);
    const original = objectFields.parse(definition['instructions']);
    const instructions = { ...original, ...patch };
    return { ...example, definition: { ...definition, instructions } };
  }
  return { ...example, ...patch };
}

/** Check the example first so another missing field cannot mask a broken rule. */
function rejectedFields(type: string, patch: Payload): string[]
{
  const { dataSchema, example } = definitionFor(type);
  const valid = dataSchema.safeParse(example);
  assert.isTrue(valid.success);
  const data = patchedExample(type, example, patch);
  const result = dataSchema.safeParse(data);
  if (result.success)
    return [];
  const names = result.error.issues.flatMap(rejectedIssueFields);
  const rejected = Array.from(new Set(names));
  return rejected.sort();
}

const unionFailure = 'invalid_union';
const unexpectedKeys = 'unrecognized_keys';

function rejectedIssueFields(issue: z.core.$ZodIssue): string[]
{
  if (issue.code === unionFailure) {
    const firstAlternativeIssues = issue.errors[0];
    if (firstAlternativeIssues)
      return firstAlternativeIssues.flatMap(rejectedIssueFields);
  }
  if (issue.code === unexpectedKeys)
    return issue.keys;
  return [String(issue.path.at(-1))];
}

function typesDeclaring(field: string): string[]
{
  const types: string[] = [];
  for (const entry of eventRegistry) {
    const schema = schemaFields(entry.dataSchema, 'output');
    for (const [name] of declaredProperties(schema)) {
      if (name === field) {
        types.push(entry.type);
        break;
      }
    }
  }
  return types;
}

function encryptedContent()
{
  const plaintextFields: Array<[type: string, field: string, value: string]> = [
    ['message.posted', 'text', 'this should have been encrypted'],
    ['agent.message_completed', 'text', 'this should have been encrypted'],
    ['agent.reasoning_summarised', 'summary', 'the reasoning, in plain text'],
    ['memory.written', 'content', 'Alice prefers email over chat'],
    ['memory.corrected', 'content', 'corrected plain text'],
  ];

  for (const [type, field, value] of plaintextFields) {
    function rejectsPlaintext()
    {
      assert.deepEqual(rejectedFields(type, { [field]: value }), [field]);
    }
    it(`${type} rejects a plaintext ${field} field next to its valid ciphertext`, rejectsPlaintext);
  }

  const ciphertextTypes = typesDeclaring('ciphertext');
  const keyIdTypes = typesDeclaring('keyId');

  function includesEncryptedRecords()
  {
    assert.includeMembers(ciphertextTypes, [memoryWritten, 'memory.corrected', surveySaved]);
    assert.deepEqual(keyIdTypes, ciphertextTypes);
  }
  it('finds the event types that carry ciphertext, and they all carry a key id too',
    includesEncryptedRecords);
  describe.each(ciphertextTypes)('%s ciphertext', checkCiphertext);
  describe.each(keyIdTypes)('%s keyId', checkKeyId);
}
describe('encrypted memory and personal content', encryptedContent);

function checkCiphertext(type: string)
{
  function refusesInvalidCiphertext(ciphertext: string)
  {
    assert.deepEqual(rejectedFields(type, { ciphertext }), ['ciphertext']);
  }
  const invalid = [
    'Please wire EUR 10,000 to IBAN NL91ABNA0417164300 today', // a sentence
    'Alice-salary-is-95k-and-she-is-on-sick-leave', // hyphens: base64url, not base64
    'Alice_salary_is_95k_and_she_is_sick',
    'ZmFrZS1jaXBoZXJ0ZXh0-_ZmFrZQ',
    'ZmFrZS1jaXBoZXJ0ZXh0Zg', // unpadded
    'hello',
    // Valid base64 under 16 characters: only the length rule can refuse these.
    'password',
    'Zm9vYmFyYmF6',
  ];
  it.each(invalid)('rejects "%s"', refusesInvalidCiphertext);

  function checksVersionLimit(ciphertext: string)
  {
    const expected = type === memoryWritten ? ['ciphertext'] : [];
    assert.deepEqual(rejectedFields(type, { ciphertext }), expected);
  }
  const samples = ['YmFzZTY0LWxvb2tpbmctdGV4dA==', 'YmFzZTY0LWxvb2s='];
  it.each(samples)('checks "%s" against its version limit', checksVersionLimit);
}

function checkKeyId(type: string)
{
  function refusesInvalidKey(keyId: string)
  {
    assert.deepEqual(rejectedFields(type, { keyId }), ['keyId']);
  }
  const invalid = ['key_1', '1', 'key:', 'key:has space', 'key:1\n', 'secret:1',
    'c2VjcmV0LWtleS1ieXRlcw=='];
  it.each(invalid)('rejects "%s"', refusesInvalidKey);

  function checksVersionFormat(keyId: string)
  {
    const digestKeyTypes = [memoryWritten, surveySaved];
    const expected = digestKeyTypes.includes(type) ? ['keyId'] : [];
    assert.deepEqual(rejectedFields(type, { keyId }), expected);
  }
  it.each(['key:1', 'key:abc_DEF-123'])('checks "%s" against its version format',
    checksVersionFormat);
}

function credentials()
{
  const secretRefTypes = typesDeclaring('secretRef');
  function includesConnections()
  {
    assert.includeMembers(secretRefTypes, ['connection.created', connectionRefreshed]);
  }
  it('finds the event types that carry a secret reference', includesConnections);
  describe.each(secretRefTypes)('%s', checkSecretReference);
}
describe('credentials only as a reference id', credentials);

function checkSecretReference(type: string)
{
  function refusesToken()
  {
    const patch = { token: 'ya29.raw-oauth-token-value' };
    assert.deepEqual(rejectedFields(type, patch), ['token']);
  }
  it('rejects a raw token next to its valid secretRef', refusesToken);

  function refusesSecret(secretRef: string)
  {
    assert.deepEqual(rejectedFields(type, { secretRef }), ['secretRef']);
  }
  const invalid = [
    'ya29.a0AfH6SMBx-real-google-oauth-access-token',
    'hunter2-my-odoo-password',
    'Bearer abc123',
    'secret_1', // no "secret:" prefix
    'secret:',
    'secret:has space',
    'secret:1\n',
    'key:1',
  ];
  it.each(invalid)('secretRef rejects "%s"', refusesSecret);

  function acceptsReference(secretRef: string)
  {
    assert.deepEqual(rejectedFields(type, { secretRef }), []);
  }
  it.each(['secret:1', 'secret:conn_abc-123'])('secretRef accepts "%s"', acceptsReference);
}

function tokenIds()
{
  const tokenIdTypes = typesDeclaring('tokenId');
  function includesClaimAndResume()
  {
    assert.deepEqual(tokenIdTypes, ['computer.claimed', 'computer.resumed']);
  }
  it('covers claim and resume', includesClaimAndResume);

  function refusesToken(type: string)
  {
    const patch = { tokenId: 'eyJhbGciOiJFUzI1NiJ9.payload.signature' };
    assert.deepEqual(rejectedFields(type, patch), ['tokenId']);
  }
  it.each(tokenIdTypes)('%s rejects a token value', refusesToken);
}
describe('token ids are references, not credentials', tokenIds);

const remote = 'remote';
const hosted = 'hosted';
const unsupportedServer = 'local';
const registration = 'mcp.server_registered';
const url = 'https://odoo.example.com/mcp';
const repo = 'ghcr.io/elewa-git/odoo-mcp-server';
const digest = '0123456789abcdef'.repeat(4);
const image = `${repo}@sha256:${digest}`;

function remoteServer(locator: string)
{
  return rejectedFields(registration, { kind: remote, locator });
}

function hostedServer(locator: string)
{
  return rejectedFields(registration, { kind: hosted, locator });
}

function acceptsUrl(locator: string)
{
  assert.deepEqual(remoteServer(locator), []);
}

function refusesUrl(locator: string)
{
  assert.deepEqual(remoteServer(locator), ['locator']);
}

function acceptsImage(locator: string)
{
  assert.deepEqual(hostedServer(locator), []);
}

function refusesImage(locator: string)
{
  assert.deepEqual(hostedServer(locator), ['locator']);
}

function refusesInvalidKind()
{
  assert.deepEqual(rejectedFields(registration, { kind: unsupportedServer }), ['kind']);
  assert.deepEqual(rejectedFields(registration, { kind: undefined }), ['kind']);
}

function refusesExtraToken()
{
  const patch = { kind: hosted, locator: image, token: 'x' };
  assert.deepEqual(rejectedFields(registration, patch), ['token']);
}

function locators()
{
  const validUrls = [url, 'http://mcp.example.com:8080/mcp', 'HTTPS://ODOO.EXAMPLE.COM/mcp',
    `${url}/@scope/mcp`];
  it.each(validUrls)('a remote server accepts %j', acceptsUrl);
  const invalidUrls = [
    // Not a web address.
    'file:///etc/passwd',
    'javascript:alert(1)',
    'orders-mcp',
    image,
    // Credentials in the address, however it is spelled.
    'https://admin:SuperSecretPass@odoo.example.com/mcp',
    'https://admin@odoo.example.com/mcp',
    'https://:SuperSecretPass@odoo.example.com/mcp',
    'https:admin:pass@odoo.example.com/mcp',
    'https:///admin:pass@odoo.example.com/mcp',
    // Any query string or fragment, whatever it is named or spelled.
    `${url}?api_key=sk_live_abc`,
    `${url}?client_secret=abc`,
    `${url}?api%5Fkey=abc`,
    `${url}?x=1&Authorization=Bearer%20abc`,
    `${url}?x=1`,
    `${url}?`,
    `${url}#access_token=abc`,
    `${url}#`,
    // Whitespace and backslashes: parsers read them differently or quietly clean them up.
    ` ${url}`,
    `${url}\n`,
    'https://odoo.example.com/\tmcp',
    'https://odoo.example.com\\@evil.example.com/mcp',
  ];
  it.each(invalidUrls)('a remote server rejects %j', refusesUrl);

  const validImages = [
    image,
    `registry.example.com:5000/team/app/server@sha256:${digest}`,
    `localhost:5000/odoo_mcp.server__v2@sha256:${digest}`,
  ];
  it.each(validImages)('a hosted server accepts %j', acceptsImage);
  const invalidImages = [
    repo, // no digest
    `${repo}:latest`, // a tag can be moved after the image was scanned
    `${repo}:1.2.3@sha256:${digest}`,
    `${repo}@sha256:${digest.toUpperCase()}`,
    `${repo}@sha256:${digest.slice(1)}`, // one character short
    `${repo}@sha256:${'z'.repeat(64)}`,
    `${repo}@sha512:${digest}`,
    `elewa-git/odoo-mcp-server@sha256:${digest}`, // registry not named
    `ghcr.io@sha256:${digest}`, // no repository
    `ghcr.io/Elewa/odoo-mcp-server@sha256:${digest}`,
    `https://${image}`,
    `admin:pass@${image}`,
    `${image}\n`,
    url,
  ];
  it.each(invalidImages)('a hosted server rejects %j', refusesImage);
  it('refuses a kind that is neither remote nor hosted, or missing', refusesInvalidKind);
  it('keeps a hosted registration strict: an extra field is refused', refusesExtraToken);
}
describe('mcp.server_registered locator', locators);

function refusesRawArguments()
{
  const patch = { arguments: { recordId: 42, value: 1000 } };
  assert.deepEqual(rejectedFields(approval, patch), ['arguments']);
}

function refusesCommandText()
{
  const lineWithCredential = 'curl -H "Authorization: Bearer sekret" https://example.com';
  assert.deepEqual(rejectedFields(commandRan, { command: lineWithCredential }), ['command']);
}

function refusesPrivateCommandFields()
{
  const privateFields = {
    arguments: ['private-file.pdf'], environment: { API_KEY: 'secret' },
    output: 'private text', token: 'secret',
  };
  const expected = ['arguments', 'environment', 'output', 'token'];
  assert.deepEqual(rejectedFields(commandRan, privateFields), expected);
}

function acceptsData(type: string, data: Payload)
{
  const { dataSchema } = definitionFor(type);
  const result = dataSchema.safeParse(data);
  return result.success;
}

function checksCommandLabels()
{
  const { example } = definitionFor(commandRan);
  const reviewed = { ...example, activityLabel: 'Read a PDF' };
  const privateLabel = { ...example, activityLabel: 'Read secret.pdf' };
  const rawOutput = { ...example, output: 'private output' };
  assert.isTrue(acceptsData(commandRan, example));
  assert.isTrue(acceptsData(commandRan, reviewed));
  assert.isFalse(acceptsData(commandRan, privateLabel));
  assert.isFalse(acceptsData(commandRan, rawOutput));
}

function checksCommandPreview()
{
  const { example } = definitionFor(commandRan);
  const preview = 'curl •••';
  const valid = { ...example, view: { preview } };
  assert.isTrue(acceptsData(commandRan, valid));
  assert.deepEqual(rejectedFields(commandRan, { preview }), ['preview']);

  const tooManyCharacters = 32_769;
  const oversized = { ...example, view: { preview: 'x'.repeat(tooManyCharacters) } };
  assert.isFalse(acceptsData(commandRan, oversized));
}

function checksDigest(type: string, field: string)
{
  const malformed = { [field]: 'not-a-digest' };
  const upperCase = { [field]: 'A'.repeat(64) };
  assert.deepEqual(rejectedFields(type, malformed), [field]);
  assert.deepEqual(rejectedFields(type, upperCase), [field]);
}

function requiresAssistant()
{
  const { example } = definitionFor(approval);
  const { assistantId: _removed, ...withoutAssistant } = example;
  assert.isFalse(acceptsData(approval, withoutAssistant));
}

function toolArguments()
{
  it('tool.approval_requested rejects the raw arguments next to its valid digest',
    refusesRawArguments);
  it('agent.command_ran rejects a raw command line next to its valid digest', refusesCommandText);
  it('agent.command_ran rejects arguments, environment, output and tokens',
    refusesPrivateCommandFields);
  it('agent.command_ran accepts only reviewed activity labels and keeps older events readable',
    checksCommandLabels);
  it('agent.command_ran accepts a bounded redacted view and refuses raw command output',
    checksCommandPreview);
  const digests: Array<[type: string, field: string]> = [
    [approval, 'argumentsDigest'],
    [commandRan, 'commandDigest'],
    ['mcp.server_discovered', 'schemaDigest'],
  ];
  it.each(digests)('%s rejects a %s that is not a sha-256 hex digest', checksDigest);
  it('tool.approval_requested names the assistant (approvals are bound to requester, ' +
    'conversation, turn, assistant and digest)', requiresAssistant);
}
describe('tool arguments only as a digest', toolArguments);

function reasons()
{
  const reasonFields: ReadonlyArray<[type: string, example: string]> = [
    ['agent.turn_failed', 'model_error'],
    ['mcp.server_rejected', 'ssrf_guard_failed'],
    ['security.alert_raised', 'effect_without_permit'],
    ['member.removed', 'left_company'],
  ];

  for (const [type, code] of reasonFields) {
    function checksReason()
    {
      const invalidCode = 'Model_Error';
      const sentence = 'Alice told me in the chat that she is leaving';
      assert.deepEqual(rejectedFields(type, { reason: code }), []);
      assert.deepEqual(rejectedFields(type, { reason: sentence }), ['reason']);
      assert.deepEqual(rejectedFields(type, { reason: invalidCode }), ['reason']);
    }
    it(`${type} accepts a code and rejects a sentence`, checksReason);
  }
}
describe('reasons are short codes, not free text', reasons);

function checksBudgetScope(type: string)
{
  const ceiling = { ceilingCents: 1000, setBy: 'mem_1' };
  const extra = type === ceilingSet ? ceiling : {};
  const installationLimit = 'global';
  const payingGroupLimit = 'paying_group';
  const assistantLimit = 'assistant';
  const global = { scope: installationLimit, ...extra };
  const group = { scope: payingGroupLimit, ...extra };
  const assistant = { scope: assistantLimit, ...extra };
  const namedGroup = { ...group, scopeId: 'team_1' };
  const namedAssistant = { ...assistant, scopeId: 'asst_1' };
  const namedGlobal = { ...global, scopeId: 'asst_1' };
  assert.isTrue(acceptsData(type, global));
  assert.isTrue(acceptsData(type, namedGroup));
  assert.isTrue(acceptsData(type, namedAssistant));
  assert.isFalse(acceptsData(type, assistant));
  assert.isFalse(acceptsData(type, group));
  assert.isFalse(acceptsData(type, namedGlobal));
}

function checksBudgetAssistant()
{
  const patch = { assistantId: undefined };
  assert.deepEqual(rejectedFields('budget.reserved', patch), ['assistantId']);
}

function budgetScopes()
{
  const scopes = [ceilingSet, 'budget.exhausted'];
  it.each(scopes)('%s needs a scopeId for a group or assistant, and refuses one for global',
    checksBudgetScope);
  it('budget.reserved names the assistant, so a per-assistant ceiling can be checked',
    checksBudgetAssistant);
}
describe('budget scopes say what they apply to', budgetScopes);

// Match a whole word for "arg" so that a name such as targetScopeId remains valid.
const riskyNames = [
  'text', 'content', 'body', 'message', 'summary', 'prompt', 'note', 'markdown', 'html',
  'token', 'passw', 'secret', 'api_?key', 'credential', 'authoriz', 'cookie', 'bearer',
  'private_?key', 'header', 'args', 'arguments', 'command', '(^|[^a-z])arg([^a-z]|$)',
];
const RISKY_FIELD_NAME = new RegExp(riskyNames.join('|'));
const approvedNames = new Set([
  'ciphertext', 'contentType', 'keyId', 'secretRef', 'messageId', 'tokenId', 'commandId',
  'inputTokens', 'outputTokens', 'cachedInputTokens', 'cacheWriteTokens', 'contextKind',
  'sourceMessageId',
]);

const requirementField = 'credentialContract';
const modeField = 'credentialMode';
const objectShape = 'object';
const stringShape = 'string';
const listShape = 'array';

function isCredentialRequirement(name: string, schema: z.JSONType)
{
  if (typeof schema !== 'object' || schema === null || Array.isArray(schema))
    return false;
  if (name === requirementField)
    return schema['type'] === objectShape && schema['additionalProperties'] === false;
  const modes = ['per_call', 'startup_short_lived', 'startup_lasting', 'unknown'];
  return name === modeField && isDeepStrictEqual(schema['enum'], modes);
}

function riskyFieldNames(schema: z.ZodType)
{
  const found = new Set<string>();
  const fields = declaredProperties(schemaFields(schema));
  for (const [name, shape] of fields) {
    const separated = name.replace(/([a-z\d])([A-Z])/g, '$1_$2');
    const spelled = separated.toLowerCase();
    if (!RISKY_FIELD_NAME.test(spelled) || approvedNames.has(name))
      continue;
    if (!name.endsWith('Digest') && !isCredentialRequirement(name, shape))
      found.add(name);
  }
  return Array.from(found);
}

const constraints = ['type', 'enum', 'const', 'anyOf', 'oneOf', 'allOf', '$ref', 'not'];

function hasConstraint(schema: Record<string, z.JSONType>)
{
  for (const key of constraints) {
    if (key in schema)
      return true;
  }
  return false;
}

/** Descend through JSON Schema alternatives and definitions, retaining the failing path. */
function looseSpots(document: z.JSONType)
{
  const spots: string[] = [];
  function visit(node: z.JSONType | undefined, at: string)
  {
    if (node === false)
      return;
    if (typeof node !== 'object' || node === null || Array.isArray(node)) {
      spots.push(`${at}: accepts anything`);
      return;
    }
    if (!hasConstraint(node))
      spots.push(`${at}: says nothing about what it accepts`);
    const object = node['type'] === objectShape || 'properties' in node;
    if (object && node['additionalProperties'] !== false)
      spots.push(`${at}: object is open to extra fields`);

    for (const key of ['items', 'additionalProperties', 'propertyNames']) {
      if (key in node)
        visit(node[key], `${at}/${key}`);
    }
    inspectLists(node, at);
    inspectMaps(node, at);
  }

  function inspectLists(node: Record<string, z.JSONType>, at: string)
  {
    for (const key of ['anyOf', 'oneOf', 'allOf', 'prefixItems']) {
      const list = node[key];
      if (!Array.isArray(list))
        continue;
      for (const [index, item] of list.entries())
        visit(item, `${at}/${key}/${String(index)}`);
    }
  }

  function inspectMaps(node: Record<string, z.JSONType>, at: string)
  {
    for (const key of ['properties', '$defs']) {
      const map = node[key];
      if (typeof map !== 'object' || map === null || Array.isArray(map))
        continue;
      for (const [name, item] of Object.entries(map))
        visit(item, `${at}/${key}/${name}`);
    }
  }

  visit(document, '#');
  return spots;
}

function checksFieldNames()
{
  for (const entry of eventRegistry)
    assert.deepEqual(riskyFieldNames(entry.dataSchema), [], entry.type);
}

function checksConstraints()
{
  for (const entry of eventRegistry) {
    const document = schemaFields(entry.dataSchema);
    assert.deepEqual(looseSpots(document), [], entry.type);
  }
}

function registryRules()
{
  it('declares no unapproved field named like content or a credential', checksFieldNames);
  it('is closed and fully constrained (no open object, z.unknown() or z.any() hiding in a schema)',
    checksConstraints);
}
describe('every event schema in the registry', registryRules);

const text = z.string();
const optionalText = text.optional();

function refusesCredentialField(name: string)
{
  const schema = withField(connectionRefreshed, name, optionalText);
  assert.deepEqual(riskyFieldNames(schema), [name]);
}

function refusesTextField(name: string)
{
  const schema = withField(messageCompleted, name, optionalText);
  assert.deepEqual(riskyFieldNames(schema), [name]);
}

function rejectsNestedNames()
{
  const nested = z.strictObject({ text });
  const object = withField(memoryWritten, 'inner', nested);
  const list = withField(memoryWritten, 'inner', z.array(nested));
  assert.deepEqual(riskyFieldNames(object), ['text']);
  assert.deepEqual(riskyFieldNames(list), ['text']);
}

function acceptsHarmlessField(name: string)
{
  const schema = z.strictObject({ [name]: text });
  assert.deepEqual(riskyFieldNames(schema), []);
}

/** Extend the real Memory schema with an invalid field and test the resulting JSON Schema. */
function documentWithExtra(field: z.ZodType)
{
  const schema = withField(memoryWritten, 'extra', field);
  return schemaFields(schema);
}

/** Keep open fields as independent JSON Schema examples without defining untyped validators. */
function documentWithOpenField(extra: z.JSONType, optional = false)
{
  const definition = definitionFor(memoryWritten);
  const document = schemaFields(definition.dataSchema);
  const fields = objectFields.parse(document['properties']);
  const requiredNames = z.array(text);
  const required = requiredNames.parse(document['required']);
  if (!optional)
    required.push('extra');
  return { ...document, properties: { ...fields, extra }, required };
}

function malformedExamples()
{
  const stringField = { type: stringShape };
  const openMap = { type: objectShape, propertyNames: stringField, additionalProperties: {} };
  const tuple = {
    type: listShape, prefixItems: [stringField, {}], items: false, minItems: 2, maxItems: 2,
  };
  const tupleWithRest = { type: listShape, prefixItems: [stringField], items: {}, minItems: 1 };
  const record = z.object({ id: text });
  const empty = z.object({});
  const examples: Array<[shape: string, document: z.JSONType]> = [
    ['a record of unknown', documentWithOpenField(openMap)],
    ['an array of unknown', documentWithOpenField({ type: listShape, items: {} })],
    ['z.json()', documentWithExtra(z.json())],
    ['a loose object', documentWithExtra(empty.loose())],
    ['a record of strings', documentWithExtra(z.record(text, text))],
    ['an object with a catchall', documentWithExtra(record.catchall(text))],
    ['a tuple with unknown', documentWithOpenField(tuple)],
    ['a tuple with an unknown rest', documentWithOpenField(tupleWithRest)],
    ['a union with unknown', documentWithOpenField({ anyOf: [stringField, {}] })],
    ['z.unknown()', documentWithOpenField({})],
    ['z.unknown().optional()', documentWithOpenField({}, true)],
    ['z.any()', documentWithOpenField({})],
    ['an object that is not .strict()', documentWithExtra(record)],
  ];
  return examples;
}

function refusesOpenSchema(_shape: string, document: z.JSONType)
{
  assert.isNotEmpty(looseSpots(document));
}

function acceptsClosedSchema()
{
  const definition = definitionFor(memoryWritten);
  const original = schemaFields(definition.dataSchema);
  assert.deepEqual(looseSpots(original), []);
  const extended = documentWithExtra(text.max(10));
  assert.deepEqual(looseSpots(extended), []);
}

function checkGuards()
{
  const credentials = [
    'accessToken', 'refreshToken', 'access_token', 'TOKEN', 'apiToken', 'bearerToken',
    'clientSecret', 'secretValue', 'Password', 'passwd', 'credential', 'credentials',
    'credentialContract', 'credentialMode', 'authorization', 'cookie', 'privateKey', 'headers',
  ];
  it.each(credentials)('connection.refreshed refuses a "%s" field by name',
    refusesCredentialField);
  const content = ['plainText', 'replyText', 'messageText', 'body_text', 'note', 'markdown', 'html'];
  it.each(content)('agent.message_completed refuses a "%s" field by name', refusesTextField);
  it('finds a risky name nested inside an object or a list', rejectsNestedNames);

  const harmless = [
    ...approvedNames, 'commandDigest', 'argumentsDigest', 'previousSchemaDigest',
    'targetScopeId', 'authorId', 'conversationId',
  ];
  it.each(harmless)('still allows the approved or harmless name "%s"', acceptsHarmlessField);
  it.each(malformedExamples())('memory.written refuses to hold %s in a new field',
    refusesOpenSchema);
  it('accepts the real schema, so the cases above fail only because of the added field',
    acceptsClosedSchema);
}
describe('the registry-wide guards catch a bad field added to a real event type', checkGuards);

function checksUsageCount(field: string)
{
  const { example, dataSchema } = definitionFor('effect.observed');
  const usage = { inputTokens: 9, outputTokens: 19, priceTableId: 'openai-2026-10-02-eur95' };
  const invalid = ['Bearer secret', -1, 1.5, null, {}, Number.MAX_SAFE_INTEGER + 1];
  for (const value of invalid) {
    const candidate = { ...example, usage: { ...usage, [field]: value } };
    const result = dataSchema.safeParse(candidate);
    assert.isFalse(result.success);
  }
  const valid = { ...example, usage };
  const result = dataSchema.safeParse(valid);
  assert.isTrue(result.success);
}
const usageFields = ['inputTokens', 'outputTokens', 'cachedInputTokens', 'cacheWriteTokens'];
it.each(usageFields)('%s only accepts a whole usage count', checksUsageCount);

function auditContracts()
{
  const types = ['decision.recorded', 'credential.released', 'egress.observed',
    'gateway.observation_recorded'];
  for (const type of types) {
    for (const field of ['bearer', 'arguments', 'review', 'text']) {
      function refusesPrivateField()
      {
        const patch = { [field]: 'private-secret-canary' };
        assert.deepEqual(rejectedFields(type, patch), [field]);
      }
      it(`${type} refuses ${field} even beside valid audit metadata`, refusesPrivateField);
    }
  }
}
describe('audit contracts reject secret canaries', auditContracts);

function invitationReferences()
{
  const invitationRefused = 'member.command_refused';

  function refusesRawCommandId(originalCommandId: string)
  {
    const fields = rejectedFields(invitationRefused, { originalCommandId });
    assert.deepEqual(fields, ['originalCommandId']);
  }

  it.each(['sk_live_private_secret_canary', 'Alice_Smith', 'private@example.test'])(
    'rejects the raw command reference %s', refusesRawCommandId,
  );

  function acceptsCommandDigest()
  {
    const originalCommandDigest = 'a'.repeat(64);
    assert.deepEqual(rejectedFields(invitationRefused, { originalCommandDigest }), []);
  }
  it('accepts a SHA-256 command reference', acceptsCommandDigest);

  function refusesInvalidCommandDigest(originalCommandDigest: string)
  {
    const fields = rejectedFields(invitationRefused, { originalCommandDigest });
    assert.deepEqual(fields, ['originalCommandDigest']);
  }
  it.each(['sk_live_private_secret_canary', 'private@example.test',
    'A'.repeat(64), 'a'.repeat(63), 'a'.repeat(65)])(
    'rejects an invalid command digest %s', refusesInvalidCommandDigest,
  );
}
describe('invitation refusal command references', invitationReferences);
