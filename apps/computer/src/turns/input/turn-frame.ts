/** @file Validate the turn, assistant identity and available tools received from Server. */

import { z } from 'zod';
import { memoryTextSchema } from '@opencrane/events/memory-text';
import { AssistantKind } from '@opencrane/events-agents/kinds';
import { sharedOnly, TurnExecutionMode } from '@opencrane/events-conversations-turns/fields';
import { recordIdPattern } from '@opencrane/events-fields/ids';
import { ToolMode } from '@opencrane/events-tools-catalogue/modes';
import { chatTask, modelForTask } from '@opencrane/models/routing';
import { messageJsonSchema } from '@opencrane/protocol-json';
import { jsonObject } from '../../json/message.ts';
import type { JsonObject, JsonValue } from '../../json/message.types.ts';
import type { ToolServer, Turn } from './turn-frame.types.ts';

// A local caller can leave an optional field undefined. JSON omits it on the wire.
const optionalField = messageJsonSchema.optional();
const fieldName = z.string();
const turnFields = z.record(fieldName, optionalField);
type TurnFields = z.output<typeof turnFields>;

const maximumToolServers = 20;
const maximumToolListBytes = 48 * 1024;
const maximumDefinitions = 1_000;
const maximumDefinitionLength = 32_768;
const maximumToolNameLength = 200;
const maximumServerFieldLength = 200;

/** Require a non-empty string from the bridge message. */
export function requiredString<Fields extends object>(
  value: Fields,
  name: keyof Fields & string,
): string
{
  const result = value[name];
  if (typeof result !== 'string' || !result) {
    throw new Error('Invalid bridge field');
  }
  return result;
}

/** Validate the incoming frame before making it available to a runner. */
export function parseTurn<Frame extends object>(message: Frame): Turn
{
  const value = turnFields.parse(message);
  const executionMode = parseExecutionMode(value['executionMode']);
  const sharingClass = parseContextClass(value['sharingClass'], executionMode);
  const expiresAt = value['expiresAt'];
  const taskKind = value['taskKind'] ?? chatTask;
  const omittedAttachments = value['omittedAttachments'] ?? 0;
  if (typeof omittedAttachments !== 'number' || !Number.isSafeInteger(omittedAttachments)
    || omittedAttachments < 0) {
    throw new Error('Invalid attachment count');
  }
  if (typeof taskKind !== 'string') {
    throw new Error('Invalid task kind');
  }
  modelForTask(taskKind);
  if (typeof expiresAt !== 'number' || expiresAt <= Date.now()) {
    throw new Error('Expired turn');
  }
  const requesterId = value['requesterId'];
  if (requesterId !== undefined && (typeof requesterId !== 'string' || !requesterId)) {
    throw new Error('Invalid requester');
  }
  const turn: Turn = {
    executionMode,
    id: requiredString(value, 'id'),
    conversationId: requiredString(value, 'conversationId'),
    assistantId: requiredString(value, 'assistantId'),
    text: requiredString(value, 'text'),
    token: requiredString(value, 'token'),
    expiresAt,
    taskKind,
    attachments: value['attachments'],
    omittedAttachments,
  };
  readRoutineTurn(value, turn);
  if (sharingClass)
    turn.sharingClass = sharingClass;
  readAssistantIdentity(value, turn);
  if (typeof requesterId === 'string')
    turn.requesterId = requesterId;
  if (value['tools'] !== undefined)
    turn.tools = parseTools(value['tools']);
  return turn;
}

/** Distinguish personal assistants from team assistants. */
export function readAssistantKind<Kind>(value: Kind): Turn['assistantKind']
{
  if (value === undefined)
    return undefined;
  if (value === AssistantKind.Personal)
    return AssistantKind.Personal;
  if (value === AssistantKind.Team)
    return AssistantKind.Team;
  throw new Error('Invalid assistant kind');
}

/** Read the assistant identity and any approved persona. */
function readAssistantIdentity(value: TurnFields, turn: Turn)
{
  const kind = readAssistantKind(value['assistantKind']);
  if (kind) {
    turn.assistantKind = kind;
  }
  if (value['approvedPersona'] !== undefined) {
    // Keep the member's approved persona out of shared and routine input.
    if (kind !== AssistantKind.Personal || turn.sharingClass || turn.senderAttemptId) {
      throw new Error('Persona not allowed');
    }
    turn.approvedPersona = memoryTextSchema.parse(value['approvedPersona']);
  }
}

/** Require the linked identifiers of an unattended turn together. */
function readRoutineTurn(value: TurnFields, turn: Turn)
{
  if (value['senderAttemptId'] !== undefined) {
    if (turn.executionMode !== TurnExecutionMode.Restricted)
      throw new Error('Invalid routine mode');
    turn.threadId = requiredString(value, 'threadId');
    turn.messageId = requiredString(value, 'messageId');
    turn.rootId = requiredString(value, 'rootId');
    turn.senderAttemptId = requiredString(value, 'senderAttemptId');
  }
}

/** Read the sharing restriction that applies to the conversation. */
function parseContextClass(
  value: JsonValue | undefined,
  executionMode: Turn['executionMode'],
)
{
  if (value === undefined)
    return undefined;
  if (value !== sharedOnly || executionMode !== TurnExecutionMode.Restricted) {
    throw new Error('Invalid turn context class');
  }
  return value;
}

/** Select only supported execution modes. */
function parseExecutionMode(value: JsonValue | undefined)
{
  if (value === undefined)
    return TurnExecutionMode.MemoryFree;
  if (value === TurnExecutionMode.Restricted || value === TurnExecutionMode.MemoryFree)
    return value;
  throw new Error('Invalid execution mode');
}

/** Check the list of servers offered for this turn. */
export function parseTools<List>(input: List): ToolServer[]
{
  const checked = messageJsonSchema.safeParse(input);
  if (!checked.success)
    throw new Error('Invalid tool list', { cause: checked.error });
  const value = checked.data;
  if (!Array.isArray(value) || value.length > maximumToolServers)
    throw new Error('Invalid tool list');
  const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
  if (bytes > maximumToolListBytes)
    throw new Error('Tool list too large');
  return value.map(parseToolServer);
}

/** Check one tool server and its permitted operations. */
function parseToolServer(value: JsonValue): ToolServer
{
  const server = jsonObject(value);
  checkFields(server, ['key', 'serverId', 'connectionId', 'serverInfo', 'definitions', 'modes']);
  const key = requiredString(server, 'key');
  const serverId = requiredString(server, 'serverId');
  const connectionId = requiredString(server, 'connectionId');
  if (!/^oc_[a-f0-9]{10}$/u.test(key)
    || !recordIdPattern.test(serverId) || !recordIdPattern.test(connectionId)) {
    throw new Error('Invalid tool server id');
  }
  const definitions = server['definitions'];
  if (!Array.isArray(definitions) || definitions.length > maximumDefinitions
    || !definitions.every(isDefinition)) {
    throw new Error('Invalid tool definitions');
  }
  const modes: ToolServer['modes'] = {};
  const suppliedModes = jsonObject(server['modes']);
  for (const [name, mode] of Object.entries(suppliedModes)) {
    if (!name || name.length > maximumToolNameLength
      || (mode !== ToolMode.Allow && mode !== ToolMode.Ask))
      throw new Error('Invalid tool mode');
    modes[name] = mode;
  }
  const toolServer: ToolServer = { key, serverId, connectionId, definitions, modes };
  if (server['serverInfo'] !== undefined) {
    const info = jsonObject(server['serverInfo']);
    checkFields(info, ['name', 'version']);
    const name = requiredString(info, 'name');
    const version = requiredString(info, 'version');
    if (name.length > maximumServerFieldLength || version.length > maximumServerFieldLength)
      throw new Error('Invalid server information');
    toolServer.serverInfo = { name, version };
  }
  return toolServer;
}

/** Recognise an encoded tool definition before accepting it. */
function isDefinition(value: JsonValue): value is string
{
  return typeof value === 'string' && value.length <= maximumDefinitionLength;
}

/** Reject fields that the tool contract does not recognise. */
function checkFields(value: JsonObject, fields: string[])
{
  for (const field of Object.keys(value)) {
    if (!fields.includes(field))
      throw new Error('Unknown tool field');
  }
}
