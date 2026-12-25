/** @file Name the symbols used by the conversation controls, status marks and message list. */

/** Choose a symbol by its meaning in chat, even where two actions share a drawing. */
export const ChatIcon = {
  /** Identify a reply from the assistant. */
  Agent: 'agent',
  /** Show that the assistant is still working. */
  Working: 'working',
  /** Mark a completed reply or successful action. */
  Done: 'done',
  /** Mark a failed turn or action. */
  Failed: 'failed',
  /** Dismiss a panel or message. */
  Close: 'close',
  /** Indicate that the conversation is read-only. */
  Closed: 'closed',
  /** Show a pending action or recent sessions. */
  Clock: 'clock',
  /** Start a reply or direct chat. */
  Reply: 'reply',
  /** Open notes associated with the session. */
  Notes: 'notes',
  /** Open connected apps. */
  Apps: 'apps',
  /** Show that an action is blocked. */
  Block: 'block',
  /** Indicate that a feature is disabled. */
  Dash: 'dash',
  /** Ask the active turn to stop. */
  Stop: 'stop',
  /** Mark a reply after the assistant confirms a stop. */
  Stopped: 'stopped',
  /** Start a new session. */
  Plus: 'plus',
  /** Send the composed message. */
  Send: 'send',
  /** Open session navigation on a phone. */
  Menu: 'menu',
  /** Attach a file to the conversation. */
  Upload: 'upload',
  /** Open the session file list. */
  Folder: 'folder',
  /** Open organisation settings. */
  Settings: 'settings',
  /** Toggle the session panel. */
  Panel: 'panel',
  /** Expand or collapse inline details. */
  Chevron: 'chevron',
  /** Show the session mark for another participant or an open session. */
  Open: 'open',
} as const;
