/** @file Check the saved tool server source and the options allowed for that source. */
import { z } from 'zod';

import { id } from '@opencrane/events-fields';
import { hostedCredentialContractSchema } from '@opencrane/events-tools-credentials/startup';

import { hostedImageInstallationSchema } from './installation.ts';
import { hostedLocatorSchema, remoteLocatorSchema } from './locators.ts';
import { ToolServerSource } from './source.types.ts';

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
