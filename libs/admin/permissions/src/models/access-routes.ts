/** @file Connect model, tool and destination settings to the organisation routes. */

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { BadReadInput, registerPermissionRoutes } from '@opencrane/admin-requests';
import type { PermissionOperations } from '@opencrane/admin-requests/operations';
import type { AuthConfig } from '@opencrane/auth/config';
import { grantStream } from '@opencrane/authz/members';
import { providerModelIdSchema } from '@opencrane/events-models-providers/ids';
import {
  publicGrantRow,
  projectionCheckpoint,
  projectionStatus,
} from '@opencrane/models/access-projection';
import { models } from '@opencrane/models-pricing';
import { readActiveMember } from '@opencrane/people/member-authority';
import type { GroupOptions as ModelAccessOptions } from '@opencrane/people/group-options';
import { readModelAccessCandidates, readModelGrantRows } from '@opencrane/projections/model-access';
import {
  modelAccessCandidatesQuerySchema,
  modelAccessCandidatesResponseSchema,
  modelAccessResponseSchema,
  notAvailableYet,
} from '@opencrane/protocol-models-access';
import { getDomains, saveDomains } from '../egress/domains.ts';
import { readToolAccess, readToolCandidates } from '../integrations/access-reads.ts';
import { writeToolAccess, readToolAccessChange } from '../integrations/access-changes.ts';
import { writeAccess, readChange } from './access-changes.ts';

const modelParameter = z.object({ modelId: providerModelIdSchema });
const parameters = modelParameter.strict();

/** Connect the settings routes to the operations that check permission and save changes. */
export function registerModelAccessRoutes(
  app: FastifyInstance,
  config: AuthConfig,
  options?: ModelAccessOptions,
): void
{
  const operations: PermissionOperations = {
    readAccess,
    readCandidates,
    writeAccess,
    readChange,
    readToolAccess,
    readToolCandidates,
    writeToolAccess,
    readToolAccessChange,
    getDomains,
    saveDomains,
  };
  registerPermissionRoutes(app, config, operations, options);
}

/** Show current grants only after checking the member can manage model access. */
async function readAccess(request: FastifyRequest, reply: FastifyReply,
  options: ModelAccessOptions, memberId: string)
{
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  const { modelId } = parseInput(parameters.safeParse(request.params));
  const subject = grantStream('model', modelId);
  const expectedSequence = await options.store.head(subject);
  const position = await options.store.head();
  const checkpoint = await projectionCheckpoint(options.db);
  const grants = await readModelGrantRows(options.db, options.silo, modelId);
  const projection = projectionStatus(checkpoint, position);
  const grantRows: ReturnType<typeof publicGrantRow>[] = [];
  for (const row of grants.rows) {
    grantRows.push(publicGrantRow(row, checkpoint));
  }
  /** Exclude retired models even if their grants are still visible. */
  function supportsModel(model: (typeof models)[number])
  {
    return model.id === modelId && !model.retired;
  }
  const supported = models.some(supportsModel);
  const response = modelAccessResponseSchema.parse({
    modelId,
    expectedSequence,
    loadedAt: new Date().toISOString(),
    // This route admits only Owners and Admins, so every successful response can manage grants.
    canManage: true,
    grants: grantRows,
    grantTotal: grants.total,
    explanations: { configuredUses: { status: notAvailableYet } },
    availability: {
      registrySupported: supported,
      selectedConnection: { status: notAvailableYet },
      enabledModel: { status: notAvailableYet },
      connection: { status: notAvailableYet },
      key: { status: notAvailableYet },
      verification: { status: notAvailableYet },
    },
    projection,
  });
  return reply.send(response);
}

/** Check admin access before listing people, groups or assistants for a grant. */
async function readCandidates(request: FastifyRequest, reply: FastifyReply,
  options: ModelAccessOptions, memberId: string)
{
  await readActiveMember(options.store, options.binding, memberId, 'admin');
  parseInput(parameters.safeParse(request.params));
  const query = parseInput(modelAccessCandidatesQuerySchema.safeParse(request.query));
  const position = await options.store.head();
  const checkpoint = await projectionCheckpoint(options.db);
  const candidates = await readModelAccessCandidates(options.db, options.silo,
    query.kind, query.after, query.limit);
  const hasMore = candidates.length > query.limit;
  const rows = hasMore ? candidates.slice(0, query.limit) : candidates;
  const next = hasMore ? rows.at(-1)?.id ?? null : null;
  const response = modelAccessCandidatesResponseSchema.parse({
    rows,
    next,
    loadedAt: new Date().toISOString(),
    projection: projectionStatus(checkpoint, position),
  });
  return reply.send(response);
}

/** Report invalid request fields without passing private validation details to the caller. */
function parseInput<Value>(checked: z.ZodSafeParseResult<Value>): Value
{
  if (!checked.success)
    throw new BadReadInput();
  return checked.data;
}
