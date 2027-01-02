/** @file Describe the services needed to check who may review an uncertain charge. */
import type { GroupOptions } from '@opencrane/people-groups/options';

/** Check the same member and silo for a charge review and its resolution. */
export type EffectAccessOptions = Pick<GroupOptions, 'silo' | 'store' | 'feed' | 'binding'>;
