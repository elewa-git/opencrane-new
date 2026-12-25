/** @file Name the Codex requests that manage turns and the threads they run on. */

/** Choose the operation when a Computer sends a request to a Codex process. */
export const CodexRequest = {
  /** Start authorised work in a loaded thread. */
  TurnStart: 'turn/start',
  /** Interrupt the identified turn without starting a replacement. */
  TurnInterrupt: 'turn/interrupt',
  /** Create a fresh thread for a conversation. */
  ThreadStart: 'thread/start',
  /** Load an existing thread with the current instructions and tools. */
  ThreadResume: 'thread/resume',
  /** Release a thread subscription when a Computer stops using it. */
  ThreadUnsubscribe: 'thread/unsubscribe',
  /** Check which threads are still loaded in this process. */
  ThreadLoadedList: 'thread/loaded/list',
  /** Reload the catalogue once the private thread has been verified. */
  ReloadToolServers: 'config/mcpServer/reload',
  /** Request tool discovery for the approved private thread. */
  ListToolServers: 'mcpServerStatus/list',
} as const;

/** Choose when Codex must ask the bridge to check a private tool request. */
export const CodexPolicy = {
  /** Do not request interactive approval from a member. */
  Never: 'never',
  /** Let the private handler check a Memory consent request. */
  OnRequest: 'on-request',
} as const;

/** Select the Codex access mode within the Computer's separate process restrictions. */
export const CodexSandbox = {
  /** Allow an ordinary assistant to work in the Computer workspace. */
  Workspace: 'danger-full-access',
  /** Keep an isolated session from writing to the shared workspace. */
  ReadOnly: 'read-only',
} as const;

/** Send the authorised user input as one text item without extra elements. */
export const codexTextInput = 'text';

/** Complete the same handshake before the bridge or a private child accepts work. */
export const CodexHandshake = {
  /** Send the Computer identity and the client capabilities to Codex. */
  Initialise: 'initialize',
  /** Tell Codex it may start sending events after the initial reply. */
  Ready: 'initialized',
} as const;
