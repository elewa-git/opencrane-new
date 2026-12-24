/** @file Check changes to the tools installed on the Computer itself. */
import { z } from 'zod';

import { digestSchema, id } from '@opencrane/events-fields';

// A computer profile is one computer image plus the Codex built-in tool
// settings that go with it. Publishing a profile whose tools
// differ is `toolset.changed`; it is about the computer's own tools, not about a
// registered MCP server (that is mcp.tools_changed). It goes on the profile's own
// stream, `toolset-<profile>`, not on a computer's stream: one admin command
// changes every computer that uses the profile, and a command appends to one
// stream only. The event holds the whole profile as it now stands, not a
// difference, so replay rebuilds the `toolsets` projection from events alone.
// Nothing free-form travels in it: the image is named by its digest, the
// programs and runtimes inside it (CLI programs, local stdio MCP such as
// Playwright) by one digest of their inventory, and each built-in tool by a
// fixed name.
const imageDigestSchema = z
  .string()
  .regex(/^sha256:[0-9a-f]{64}$/, 'expected an image digest such as "sha256:<64 hex>", not a tag');

// A plain version number such as "0.46.0", with an optional pre-release part.
const codexVersionSchema = z
  .string()
  .max(64)
  .regex(/^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z][0-9A-Za-z.-]*)?$/, 'expected a version such as "0.46.0"');

// The Codex built-in tools an admin can switch on or off. A tool not named here
// is refused until someone has decided how the gateway treats it (a hosted tool
// such as web_search is allowed or stripped by the gateway on the model request).
const builtInToolSchema = z.enum(['shell', 'apply_patch', 'web_search', 'view_image', 'spawn_agent']);
const builtInToolSettingSchema = z.object({ tool: builtInToolSchema, enabled: z.boolean() }).strict();

/** Check the image, program inventory and built-in tools saved with a Computer profile. */
export const toolsetChangedDataSchema = z
  .object({
    profileId: id,
    imageDigest: imageDigestSchema,
    codexVersion: codexVersionSchema,
    // One entry per tool at most, so the same tool cannot be both on and off.
    builtInTools: z
      .array(builtInToolSettingSchema)
      .min(1)
      .refine(
        (settings) => new Set(settings.map((setting) => setting.tool)).size === settings.length,
        'each built-in tool may be listed once',
      ),
    inventoryDigest: digestSchema,
    publishedBy: id,
  })
  .strict();
