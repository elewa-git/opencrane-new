/** @file Name the kinds of history that a departure review covers. */

// Keep these stream prefixes in the order used for a departure review.
/** Name each kind of history by the prefix of its event stream. */
export const categoryNames = {
  /** Cover membership of a team. */
  Team: 'team',
  /** Cover assistants that a member or their team owns. */
  Assistant: 'assistant',
  /** Cover access given to a member, team or assistant. */
  Grant: 'grant',
  /** Cover scheduled work. */
  Routine: 'routine',
  /** Cover connected accounts. */
  Connection: 'connection',
  /** Cover the Computers of the assistants above. */
  Computer: 'computer',
} as const;

/** Allow only the kinds of history named above. */
export type InventoryCategory = typeof categoryNames[keyof typeof categoryNames];

/** List the histories whose latest position can change a member’s departure review. */
export const inventoryCategories: string[] = Object.values(categoryNames);

/** Distinguish a conversation history link from the latest position of an indexed stream. */
export const inventoryLink = {
  /** Mark a chat that a person has taken part in. */
  History: 'history',
  /** Mark the latest event of a history. */
  Stream: 'stream',
} as const;
