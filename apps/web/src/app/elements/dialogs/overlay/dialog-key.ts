/** @file Match browser keys to the actions shared by dialogs and navigation menus. */

/** Keep the keys that move focus inside a panel together. */
export const DialogKey = {
  /** Wrap through the active dialog's controls in either direction. */
  Tab: 'Tab',
  /** Move to the next control in a vertical menu. */
  Down: 'ArrowDown',
  /** Move to the next control in a horizontal menu. */
  Right: 'ArrowRight',
  /** Move to the previous control in a vertical menu. */
  Up: 'ArrowUp',
  /** Move to the previous control in a horizontal menu. */
  Left: 'ArrowLeft',
  /** Move to the first available menu control. */
  First: 'Home',
  /** Move to the last available menu control. */
  Last: 'End',
} as const;
