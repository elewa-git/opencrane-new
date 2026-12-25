/** @file Match each Codex turn and thread operation to the fields the Computer supplies. */

import type { JsonObject, JsonValue } from '../../json/message.types.ts';
import type { CodexPolicy, CodexRequest, CodexSandbox, codexTextInput } from './requests.ts';

/** A single approved block of text for the model. */
type TextInput = {
  /** Tell Codex to treat this item as text. */
  type: typeof codexTextInput;
  /** User text and any context approved for this turn. */
  text: string;
  /** The Computer never inserts rich text elements. */
  text_elements: [];
};

/** Start work only after the journal records the approved execution. */
export type CodexTurnStart = {
  /** Thread returned by the chosen Computer session. */
  threadId: string;
  /** Model selected by the authorised grant or task default. */
  model: string;
  /** Pass only the text approved for this turn. */
  input: [TextInput];
  /** Ask for consent only when private Memory is ready to answer. */
  approvalPolicy?: typeof CodexPolicy.OnRequest;
};

/** Configure a workspace thread or an ephemeral private session. */
export type CodexThreadStart = {
  /** Working directory for a persistent assistant. */
  cwd?: string;
  /** Use the model selected for this task. */
  model?: string;
  /** Never ask the user for approval while opening a thread. */
  approvalPolicy?: typeof CodexPolicy.Never;
  /** Select the workspace or the private read-only environment. */
  sandbox?: typeof CodexSandbox[keyof typeof CodexSandbox];
  /** A private thread must leave no persistent session on disk. */
  ephemeral?: true;
  /** A private thread must have no configured environments. */
  environments?: [];
  /** Apply the instructions and tool catalogue allowed for this conversation. */
  config?: JsonObject;
};

/** Identify one already loaded thread without granting additional access. */
type ExistingThread = {
  /** Codex thread assigned to this connection. */
  threadId: string;
};

/** Send only the parameters accepted by the requested operation. */
export interface CodexRequests
{
  /** Run the approved input in the selected thread. */
  [CodexRequest.TurnStart]: CodexTurnStart;
  /** Interrupt exactly one native turn. */
  [CodexRequest.TurnInterrupt]: ExistingThread & {
    /** Use the native turn identity returned by this process. */
    turnId: string;
  };
  /** Open a workspace thread or a private session. */
  [CodexRequest.ThreadStart]: CodexThreadStart;
  /** Restore a known thread, optionally updating instructions and tools. */
  [CodexRequest.ThreadResume]: ExistingThread & {
    /** Apply only the current conversation's admitted configuration. */
    config?: JsonObject;
  };
  /** Withdraw a subscription without selecting another thread. */
  [CodexRequest.ThreadUnsubscribe]: ExistingThread;
  /** Check the complete inventory without a cursor or filter. */
  [CodexRequest.ThreadLoadedList]: Record<string, never>;
  /** Reload only the catalogues already registered with this process. */
  [CodexRequest.ReloadToolServers]: Record<string, never>;
  /** Check tool discovery for the specified thread. */
  [CodexRequest.ListToolServers]: ExistingThread;
}

/** Send the arguments for one method and validate the wire value before reading its fields. */
export type CodexRpc = <Method extends keyof CodexRequests>(
  method: Method,
  params: CodexRequests[Method],
) => Promise<JsonValue | undefined>;
