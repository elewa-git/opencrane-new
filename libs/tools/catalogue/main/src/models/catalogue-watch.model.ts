/** @file Describe a tool server's published list and the settings used to watch it. */
import type {
  ToolDiscoveryEventType, mcpServerDiscoveredDataSchema,
} from '@opencrane/events-tools-catalogue';

/** Limit the watch to recording an inspection or a changed catalogue. */
export type WatchEvent =
  typeof ToolDiscoveryEventType.Checked | typeof ToolDiscoveryEventType.ToolsChanged;

/** The tools, account mode and dates that a server reported in one check. */
export type Catalogue = ReturnType<typeof mcpServerDiscoveredDataSchema.parse>;

/** Settings and services supplied by Agent Gateway. */
export interface Options {
  /** Servers to watch from the start. At most 32 are accepted. */
  serverIds: string[];
  /** Ask the server for its current tools. Stop when the signal is aborted. */
  capture: (serverId: string, signal: AbortSignal) => Promise<Catalogue>;
  /** Refuse to save anything unless this process is still in charge. */
  requireLeader: () => Promise<void>;
  /** Longest time for one check in milliseconds. Defaults to 30 seconds. */
  timeoutMs?: number;
}
