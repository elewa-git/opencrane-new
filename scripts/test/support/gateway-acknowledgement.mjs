/** @file Reproduce the original gateway delivery types and their exact public import. */

/** Start from the original delivery owner. */
export const oldDelivery = 'libs/models/src/gateway-delivery.ts';
/** Cover the first workspace move before Tools took over delivery. */
export const modelsDelivery = 'libs/models/main/src/gateway-delivery.ts';
/** Require a single copy of the checks in the current tool catalogue. */
export const toolsDelivery = 'libs/tools/catalogue/src/gateway/gateway-delivery.ts';
/** Locate the declaration compared with the original gateway reader. */
export const configurationTypes = 'libs/events/tools/gateway/src/gateway-configuration.types.ts';
/** Pin the schema supplying the saved member list to the acknowledgement type. */
export const configurationImport =
  "import type { gatewayConfigurationSchema } from './gateway-configuration.ts';";
/** Check the actual public path used to import the acknowledgement. */
export const gatewayManifest = 'libs/events/tools/gateway/package.json';
/** Keep the expected package identity independent of the production manifest. */
export const gatewayPackage = {
  name: '@opencrane/events-tools-gateway',
  exports: {
    '.': './src/gateway-configuration.ts',
    './types': './src/gateway-configuration.types.ts',
  },
};
/** Preserve the exact source type used by the delivery worker. */
export const configuration = 'type Configuration = ReturnType<typeof gatewayConfigurationSchema.parse>;';
/** Keep the fields required by the original delivery code. */
export const acknowledgement = [
  "export type GatewayAcknowledgement = Pick<Configuration, 'generation' | 'recordDigest' | 'members'> &",
  '  { position: number };',
].join('\n');
/** Exercise a description attached to the stream position. */
const positionDoc = '/** Record the exact stream position checked for the running process. */';
/** Identify the exact field whose description can be added. */
const positionMember = 'position: number';
/** Put the property description on the line required by TypeScript. */
const documentedPosition = ['{', '    ' + positionDoc, '    ' + positionMember, '  };'];
/** Keep the old type and add only a member description and whitespace. */
export const documentedAcknowledgement = acknowledgement.replace('{ position: number };',
  documentedPosition.join('\n'));
/** Require a type import from the actual owner of the checked routes. */
export const acknowledgementImport =
  "import type { GatewayAcknowledgement } from '@opencrane/events-tools-gateway/types';";

/** Reject a changed delivery, owner, binding or member even when documentation also changes. */
export const changedDeliveryContracts = [
  [toolsDelivery, "'conversation'", "'member'"],
  [toolsDelivery, '@opencrane/events-tools-gateway/types', '@opencrane/events'],
  [toolsDelivery, '@opencrane/events-tools-gateway/types', '@opencrane/events-tools-gateway'],
  [toolsDelivery, '@opencrane/events-tools-gateway/types', './other.ts'],
  [toolsDelivery, 'import type', 'import'],
  [configurationTypes, positionMember, 'position: string'],
  [configurationTypes, positionMember, 'position?: number'],
  [configurationTypes, positionMember, 'position: number; extra: number'],
  [configurationTypes, positionMember, 'position: number | string'],
  [configurationTypes, 'recordDigest', 'otherDigest'],
  [configurationTypes, 'gatewayConfigurationSchema', 'differentSchema'],
  [configurationTypes, documentedAcknowledgement, documentedAcknowledgement + ' // trailing note'],
  [configurationTypes, positionDoc, '/* Ordinary comment. */'],
  [configurationTypes, positionDoc, '// @ts-expect-error'],
  [configurationTypes, positionDoc, '/** @ts-ignore */'],
  [configurationTypes, positionDoc, '/** eslint-disable */'],
  [configurationTypes, documentedAcknowledgement, documentedAcknowledgement + '\n' + acknowledgement],
  [configurationTypes, configuration, configuration + '\n' + configuration],
  [gatewayManifest, '@opencrane/events-tools-gateway', '@opencrane/other'],
  [gatewayManifest, './src/gateway-configuration.ts', './src/other.ts'],
  [gatewayManifest, './src/gateway-configuration.types.ts', './src/other.types.ts'],
  [configurationTypes, './gateway-configuration.ts', './other.ts'],
  [configurationTypes, 'import type', 'import'],
  [configurationTypes, configurationImport, configurationImport + '\n' + configurationImport],
];
