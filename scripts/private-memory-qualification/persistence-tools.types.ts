/** @file Share the persistence attempts between the test driver and the private process. */

/** Try each supported way to save information, in the order checked by the runner. */
export const toolClasses = [
  'shell', 'file', 'browser', 'codeHost', 'externalMcp', 'skills', 'plugins', 'spawn',
] as const;
/** Identify which tool the private process must refuse. */
export type ToolClass = typeof toolClasses[number];
