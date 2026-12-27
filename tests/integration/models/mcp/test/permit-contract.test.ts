/** @file Keep Approver's permit operations identical to the ones implemented by Gateway. */
import { expectTypeOf, it } from 'vitest';

import type { ToolPermitIssuer } from '@opencrane/models-decisions-contracts';
import type { mcpDispatch } from '@opencrane/models/mcp-dispatch';
import type { McpPermitOperations } from '@opencrane/tools-mcp-dispatch/types';

type GatewayPermits = ReturnType<typeof mcpDispatch>['permits'];

/** Fail type checking if a method, parameter or result changes on either side. */
function matchesGateway()
{
  const actual = expectTypeOf<GatewayPermits>();
  actual.toEqualTypeOf<McpPermitOperations>();
  const approval = expectTypeOf<Omit<ToolPermitIssuer, 'preparationRoute'>>();
  approval.toEqualTypeOf<GatewayPermits>();
}

it('keeps the exact Gateway permit operations available to Approver', matchesGateway);
