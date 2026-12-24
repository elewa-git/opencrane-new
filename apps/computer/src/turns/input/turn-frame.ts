/** @file Validate the turn, assistant identity and available tools received from Server. */

import { recordIdPattern } from '@opencrane/events-fields/ids';
import { modelForTask } from '@opencrane/models/routing';
import { record } from '../../codex/http.ts';
import { memoryTextSchema } from '@opencrane/events/memory-text';

/** Tool server offered to Codex for this turn. */
export interface ToolServer {
  /** Short name used to address the server inside Codex. */
  key: string;
  /** Registered server identity. */
  serverId: string;
  /** Approved connection to that server. */
  connectionId: string;
  /** Optional identity reported during tool discovery. */
  serverInfo?: {
    /** Name advertised by the tool server. */
    name: string;
    /** Version advertised by the tool server. */
    version: string
  };
  /** Encoded tool definitions admitted for this turn. */
  definitions: string[];
  /** Whether each tool may run immediately or must ask first. */
  modes: Record<string, 'allow' | 'ask'>;
}

/** One admitted assistant turn with its conversation and execution permissions. */
export interface Turn {
  /** Kind of assistant receiving the request. */
  assistantKind?: 'personal' | 'team' | undefined;
  /** Approved identity text to include in the assistant instructions. */
  approvedPersona?: string | undefined;
  /** Whether the session must restrict access to private context. */
  executionMode: 'restricted' | 'memory_free';
  /** Constraint limiting the turn to shared conversation data. */
  sharingClass?: 'shared_only';
  /** Message delivered by an unattended routine. */
  messageId?: string;
  /** Routine's original conversation message. */
  rootId?: string;
  /** Routine delivery attempt authorised to start this turn. */
  senderAttemptId?: string;
  /** Prepared Codex thread when supplied. */
  threadId?: string;
  /** Unique turn identity. */
  id: string;
  /** Conversation receiving the reply. */
  conversationId: string;
  /** Assistant selected for this conversation. */
  assistantId: string;
  /** Person who requested the work when supplied. */
  requesterId?: string;
  /** Message for the assistant. */
  text: string;
  /** Short-lived permission issued for this turn. */
  token: string;
  /** Time in milliseconds when the permission expires. */
  expiresAt: number;
  /** Task used to select a model. */
  taskKind: string;
  /** Attachment details to check before reading workspace files. */
  attachments?: unknown;
  /** Number of attachments omitted from the input. */
  omittedAttachments: number;
  /** Available tool servers and their approved operations. */
  tools?: ToolServer[];
}

/** Require a non-empty string from the bridge message. */
export function requiredString(value: Record<string, unknown>, name: string) {
  const result = value[name];
  if (typeof result !== 'string' || !result) {
    throw new Error('Invalid bridge field');
  }
  return result;
}

/** Validate the incoming frame before making it available to a runner. */
export function parseTurn(value: Record<string, unknown>): Turn {
  const executionMode = parseExecutionMode(value['executionMode']);
  const sharingClass = parseContextClass(value['sharingClass'], executionMode);
  const expiresAt = value['expiresAt'];
  const taskKind = value['taskKind'] ?? 'chat_turn';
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
  if (sharingClass) turn.sharingClass = sharingClass;
  readAssistantIdentity(value, turn);
  if (typeof requesterId === 'string') turn.requesterId = requesterId;
  if (value['tools'] !== undefined) turn.tools = parseTools(value['tools']);
  return turn;
}

/** Distinguish personal assistants from team assistants. */
export function readAssistantKind(value: unknown): Turn['assistantKind'] {
  if (value !== undefined && value !== 'personal' && value !== 'team') {
    throw new Error('Invalid assistant kind');
  }
  return value;
}

/** Read the assistant identity and any approved persona. */
function readAssistantIdentity(value: Record<string, unknown>, turn: Turn) {
  const kind = readAssistantKind(value['assistantKind']);
  if (kind) {
    turn.assistantKind = kind;
  }
  if (value['approvedPersona'] !== undefined) {
    // Keep the member's approved persona out of shared and routine input.
    if (kind !== 'personal' || turn.sharingClass || turn.senderAttemptId) {
      throw new Error('Persona not allowed');
    }
    turn.approvedPersona = memoryTextSchema.parse(value['approvedPersona']);
  }
}

/** Require the linked identifiers of an unattended turn together. */
function readRoutineTurn(value: Record<string, unknown>, turn: Turn) {
  if (value['senderAttemptId'] !== undefined) {
    if (turn.executionMode !== 'restricted') throw new Error('Invalid routine mode');
    turn.threadId = requiredString(value, 'threadId');
    turn.messageId = requiredString(value, 'messageId');
    turn.rootId = requiredString(value, 'rootId');
    turn.senderAttemptId = requiredString(value, 'senderAttemptId');
  }
}

/** Read the sharing restriction that applies to the conversation. */
function parseContextClass(value: unknown, executionMode: Turn['executionMode']) {
  if (value === undefined) return undefined;
  if (value !== 'shared_only' || executionMode !== 'restricted') {
    throw new Error('Invalid turn context class');
  }
  return value;
}

/** Select only supported execution modes. */
function parseExecutionMode(value: unknown) {
  if (value === undefined) return 'memory_free';
  if (value === 'restricted' || value === 'memory_free') return value;
  throw new Error('Invalid execution mode');
}

/** Check the list of servers offered for this turn. */
export function parseTools(value: unknown): ToolServer[] {
  if (!Array.isArray(value) || value.length > 20) throw new Error('Invalid tool list');
  const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
  if (bytes > 48 * 1024) throw new Error('Tool list too large');
  return value.map(parseToolServer);
}

/** Check one tool server and its permitted operations. */
function parseToolServer(value: unknown): ToolServer {
  const server = record(value);
  checkFields(server, ['key', 'serverId', 'connectionId', 'serverInfo', 'definitions', 'modes']);
  const key = requiredString(server, 'key');
  const serverId = requiredString(server, 'serverId');
  const connectionId = requiredString(server, 'connectionId');
  if (!/^oc_[a-f0-9]{10}$/u.test(key)
    || !recordIdPattern.test(serverId) || !recordIdPattern.test(connectionId)) {
    throw new Error('Invalid tool server id');
  }
  const definitions: unknown = server['definitions'];
  if (!Array.isArray(definitions) || definitions.length > 1000
    || !definitions.every(isDefinition)) {
    throw new Error('Invalid tool definitions');
  }
  const modes: Record<string, 'allow' | 'ask'> = {};
  const suppliedModes = record(server['modes']);
  for (const [name, mode] of Object.entries(suppliedModes)) {
    if (!name || name.length > 200 || (mode !== 'allow' && mode !== 'ask')) throw new Error('Invalid tool mode');
    modes[name] = mode;
  }
  const toolServer: ToolServer = { key, serverId, connectionId, definitions, modes };
  if (server['serverInfo'] !== undefined) {
    const info = record(server['serverInfo']);
    checkFields(info, ['name', 'version']);
    const name = requiredString(info, 'name');
    const version = requiredString(info, 'version');
    if (name.length > 200 || version.length > 200) throw new Error('Invalid server information');
    toolServer.serverInfo = { name, version };
  }
  return toolServer;
}

/** Recognise an encoded tool definition before accepting it. */
function isDefinition(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 32768;
}

/** Reject fields that the tool contract does not recognise. */
function checkFields(value: Record<string, unknown>, fields: string[]) {
  for (const field of Object.keys(value)) {
    if (!fields.includes(field)) throw new Error('Unknown tool field');
  }
}
