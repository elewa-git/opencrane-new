/** @file Check the register path shared by discovery, grant and publication requests. */

import { assert, it } from 'vitest';
import { integrationServerUrl } from './register-address';

function useOneServerSegment(): void
{
  const address = integrationServerUrl('team/Orders?copy#2');
  assert.strictEqual(address, '/api/org/integrations/team%2FOrders%3Fcopy%232');
}

it('keeps a server identifier in one segment of the organisation register', useOneServerSegment);
