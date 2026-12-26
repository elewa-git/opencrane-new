/** @file Describe the reviewed catalogue and the result of a member or admin request. */
import type { decideAddon, requestAddon } from '@opencrane/tools-addons';
import type { IntegrationOptions } from '../routes.ts';

/** Load the available tools and check which of them still have a current review. */
export type Catalogue = IntegrationOptions['catalogue'];

/** Include the private cause until the route has logged a failed save. */
export type AddonSubmission =
  | Awaited<ReturnType<typeof requestAddon>>
  | Awaited<ReturnType<typeof decideAddon>>;
