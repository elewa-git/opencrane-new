/** @file Choose a horizontal tab from a browser key and the current tab position. */

/** Wrap arrow navigation and support Home and End across the available tabs. */
export function nextTabIndex(key: string, current: number, length: number): number {
  if (key === 'Home') return 0;
  if (key === 'End') return length - 1;
  if (key === 'ArrowRight') return (current + 1) % length;
  if (key === 'ArrowLeft') return (current + length - 1) % length;
  return -1;
}
