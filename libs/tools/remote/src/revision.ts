/** @file Check whether a remote tool server declared its revision requirement. */
import { z } from 'zod';

/** Refuse the call when the saved discovery reply lacks the revision capability. */
export function requireRemoteRevision(saved: string | undefined) {
  try {
    const declaration = z.object({ capabilities: z.object({
      experimental: z.record(z.string(), z.unknown()),
    }) }).parse(JSON.parse(saved ?? '{}'));
    if (Object.hasOwn(declaration.capabilities.experimental, 'io.opencrane/expectedRevision')) {
      return;
    }
  } catch { /* Refuse malformed declarations without exposing their contents. */ }
  throw new Error('Remote MCP revision unavailable');
}
