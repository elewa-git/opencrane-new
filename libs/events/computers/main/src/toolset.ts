/** @file Check the complete Computer profile used to rebuild the toolsets projection. */
import { z } from 'zod';

import { digestSchema, id } from '@opencrane/events-fields';

const text = z.string();
const maximumVersionLength = 64;
const version = text.max(maximumVersionLength);
const imageDigestSchema = text.regex(
  /^sha256:[0-9a-f]{64}$/,
  'expected an image digest such as "sha256:<64 hex>", not a tag',
);
const codexVersionSchema = version.regex(
  /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?$/,
  'expected a version such as "0.46.0"',
);

/** Restrict profile settings to the built-in tools whose use the gateway understands. */
export const BuiltInTool = {
  /** Run a command in the Computer's shell. */
  Shell: 'shell',
  /** Apply a change to files in the workspace. */
  ApplyPatch: 'apply_patch',
  /** Search the web through the model provider. */
  WebSearch: 'web_search',
  /** Inspect an image available on the Computer. */
  ViewImage: 'view_image',
  /** Start another agent to help with a task. */
  SpawnAgent: 'spawn_agent',
} as const;

const builtInToolSchema = z.enum(Object.values(BuiltInTool));
const setting = z.strictObject({ tool: builtInToolSchema, enabled: z.boolean() });
const settings = z.array(setting);
const nonEmpty = settings.min(1);

/** Require a single decision for each tool, even when repeated settings agree. */
function hasUniqueTools(entries: z.infer<typeof settings>): boolean
{
  const tools = new Set<z.infer<typeof builtInToolSchema>>();
  for (const entry of entries)
  {
    if (tools.has(entry.tool))
      return false;
    tools.add(entry.tool);
  }
  return true;
}

/** Keep the full profile in one event so replay never depends on a running Computer. */
export const toolsetChangedDataSchema = z.strictObject({
  profileId: id,
  imageDigest: imageDigestSchema,
  codexVersion: codexVersionSchema,
  builtInTools: nonEmpty.refine(hasUniqueTools, 'each built-in tool may be listed once'),
  inventoryDigest: digestSchema,
  publishedBy: id,
});
