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
