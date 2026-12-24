/** @file Identify what the locator in a registered tool server event must describe. */

/** Distinguish a remote service from a reviewed image run inside the installation. */
export const ToolServerSource = {
  /** Contact the registered HTTPS address through the remote adapter. */
  Remote: 'remote',
  /** Start the recorded image only after the installation checks pass. */
  Hosted: 'hosted',
} as const;

/** Describe the source saved by a registration and copied into the catalogue. */
export type ToolServerSource = typeof ToolServerSource[keyof typeof ToolServerSource];
