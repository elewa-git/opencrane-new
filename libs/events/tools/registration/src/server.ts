/** @file Check the saved tool server source and the options allowed for that source. */
import { z } from 'zod';

import { PrincipalKind } from '@opencrane/events-envelope';
import type { EventEnvelope, EventInput } from '@opencrane/events-envelope/types';
import { id } from '@opencrane/events-fields';
import { hostedCredentialContractSchema } from '@opencrane/events-tools-credentials/startup';

import { hostedImageInstallationSchema } from './installation.ts';
import { hostedLocatorSchema, remoteLocatorSchema } from './locators.ts';
import { ToolServerSource } from './source.types.ts';

/** Identify the registration and any refusal recorded against it. */
export const ToolRegistrationEventType = {
  /** Record the address or pinned image supplied by the registering member. */
  Registered: 'mcp.server_registered',
  /** Record why a tool could not proceed to discovery or installation. */
  Rejected: 'mcp.server_rejected',
} as const;

const mcpServerRegisteredFields = { serverId: id, registeredBy: id, catalogueRef: id.optional() };
const remoteRegistration = z.strictObject({
  kind: z.literal(ToolServerSource.Remote),
  locator: remoteLocatorSchema,
  ...mcpServerRegisteredFields,
});
const hostedRegistration = z.strictObject({
  kind: z.literal(ToolServerSource.Hosted),
  locator: hostedLocatorSchema,
  credentialContract: hostedCredentialContractSchema.optional(),
  installation: hostedImageInstallationSchema.optional(),
  ...mcpServerRegisteredFields,
});

/** Select the locator and installation checks using the recorded source of this tool server. */
export const mcpServerRegisteredDataSchema = z.discriminatedUnion('kind', [
  remoteRegistration,
  hostedRegistration.refine(credentialFreeInstallation),
]);

/** A hosted installation cannot also declare an alternative source of credentials. */
function credentialFreeInstallation(data: z.infer<typeof hostedRegistration>): boolean
{
  return data.installation === undefined || data.credentialContract === undefined;
}

/**
 * Read the first image installation only when the registering member issued the command.
 * Callers must still check the silo, stream and command they are reading.
 */
export function readHostedInstallation(event: EventEnvelope)
{
  if (event.type !== ToolRegistrationEventType.Registered)
    return;
  if (event.principal?.kind !== PrincipalKind.Human)
    return;
  const result = mcpServerRegisteredDataSchema.safeParse(event.data);
  if (!result.success)
    return;
  const record = result.data;
  if (record.kind !== ToolServerSource.Hosted || !record.installation)
    return;
  if (record.registeredBy !== event.principal.id)
    return;
  const { serverId, locator, installation } = record;
  return { serverId, locator, installation };
}

/** Keep each MCP server change on the stream named by its server ID. */
export function validMcpIdentity(
  event: EventInput<EventEnvelope['data'] | null | undefined>,
): boolean
{
  if (typeof event.data !== 'object' || event.data === null)
    return false;
  const serverId = event.data['serverId'];
  return typeof serverId === 'string' && event.subject === `mcp-${serverId}`;
}
