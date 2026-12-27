/** @file Check what the private launcher gives a personal MCP dispatch and its renewal worker. */

import { expectTypeOf, it } from 'vitest';

import type { personalDispatchOptions } from '../../../src/models/launch/personal-dispatch.ts';

/** Keep the full credential store, database and budget writer out of the dispatch contract. */
function personalDispatchContract()
{
  type Inputs = Parameters<typeof personalDispatchOptions>;
  const coordination = expectTypeOf<keyof Inputs[0]>();
  coordination.toEqualTypeOf<'lock'>();
  const budget = expectTypeOf<keyof Inputs[1]>();
  budget.toEqualTypeOf<'store'>();
  type Options = Awaited<ReturnType<typeof personalDispatchOptions>>;
  type Dispatch = NonNullable<Options['credentialDispatch']>;
  const credential = expectTypeOf<keyof Dispatch['custody']>();
  credential.toEqualTypeOf<'readAccessMaterial'>();
  const database = expectTypeOf<keyof Dispatch['db']>();
  database.toEqualTypeOf<'lock'>();
}
it('limits the personal dispatch contract to one credential reader and a lock',
  personalDispatchContract);
