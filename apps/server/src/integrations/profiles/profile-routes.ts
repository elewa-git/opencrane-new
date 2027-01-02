/** @file Connect profile and receipt reads to the member and administrator access checks. */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';

import type { AuthConfig } from '@opencrane/auth/config';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { MemberAccessRefused } from '@opencrane/people-access/member-authority';
import { readAdminDisableChange } from '@opencrane/tools-accounts-profiles-admin/disable';
import { readAdminConnectionProfile } from '@opencrane/tools-accounts-profiles-admin';
import type { GroupOptions } from '@opencrane/tools-accounts/options';
import { readOwnConnectionChange } from '@opencrane/tools-accounts-profiles-personal/change';
import { readOwnConnectionProfile } from '@opencrane/tools-accounts-profiles-personal/profile';
import { readOwnSelectionChange } from '@opencrane/tools-accounts-profiles-personal/selection';

import { registerMyTools } from '../access/my-tools.ts';
import { registerPersonalConnectionNeeds } from '../access/personal-needs-route.ts';
import { registerAddonRequests } from '../requests/addon-requests.ts';
import type { IntegrationOptions } from '../routes.ts';
import { registerConnectionSelection } from '../access/selection-route.ts';
import { registerToolPermissions } from '../access/tool-permissions.ts';
import { registerConnectionProfileList } from './profile-list-route.ts';
import { sendIntegrationFailure } from '../integration-failure.ts';
import {
  adminParameters, emptyQuery, hasGetBody, profileParameters, profileSession,
} from './profile-request.ts';
import { registerConnectionProfileRevoke } from './profile-revoke-route.ts';

const id = recordIdSchema;
const changeParameters = profileParameters.extend({ changeRef: id });
const adminChangeParameters = adminParameters.extend({ changeRef: id });
const selectionParameters = z.strictObject({ serverId: id, changeRef: id });

/** Register profile reads and changes without receiving the services that store credentials. */
export function registerConnectionProfileRead(app: FastifyInstance, config: AuthConfig,
  options?: GroupOptions, catalogue?: IntegrationOptions['catalogue'])
{
  registerMyTools(app, config, options, catalogue);
  registerToolPermissions(app, config, options, catalogue);
  registerAddonRequests(app, config, options, catalogue);
  registerPersonalConnectionNeeds(app, config, options);
  registerConnectionSelection(app, config, options);
  registerConnectionProfileRevoke(app, config, options);
  registerConnectionProfileList(app, config, options);
  const adminPath = '/api/integrations/:serverId/members/:userId/profiles/:profileId';
  const ownPath = '/api/my/tools/:serverId/profiles/:profileId';
  const selectionPath = '/api/my/tools/:serverId/selection/changes/:changeRef';
  register(adminPath, adminParameters, readAdminConnectionProfile);
  register(`${adminPath}/disable/changes/:changeRef`, adminChangeParameters, readAdminDisableChange);
  register(ownPath, profileParameters, readOwnConnectionProfile);
  register(`${ownPath}/changes/:changeRef`, changeParameters, readOwnConnectionChange);
  register(selectionPath, selectionParameters, readOwnSelectionChange);

  /** Pair each request schema with the operation that checks access to its result. */
  function register(path: string,
    schema: typeof profileParameters | typeof adminParameters | typeof changeParameters |
      typeof adminChangeParameters | typeof selectionParameters,
    reader: typeof readOwnConnectionProfile | typeof readOwnConnectionChange |
      typeof readOwnSelectionChange | typeof readAdminConnectionProfile |
      typeof readAdminDisableChange)
  {
    app.get(path, read);

    /** Reject malformed requests before looking up the member and checking their access. */
    async function read(request: FastifyRequest, reply: FastifyReply)
    {
      const caller = profileSession(request, reply, config, options);
      if ('refusal' in caller)
        return sendIntegrationFailure(reply, caller.refusal);
      try
      {
        const reference = schema.parse(request.params);
        emptyQuery.parse(request.query);
        // Reject body framing too: Fastify does not parse bodies on GET requests.
        if (hasGetBody(request))
        {
          return sendIntegrationFailure(reply, 400);
        }
        const memberId = await caller.memberId();
        const metadata = await reader(caller.options.store, caller.options.binding,
          memberId, reference);
        if (!metadata)
        {
          return sendIntegrationFailure(reply, 404);
        }
        return reply.send(metadata);
      }
      catch (error)
      {
        if (error instanceof MemberAccessRefused)
        {
          return sendIntegrationFailure(reply, 403);
        }
        if (error instanceof z.ZodError)
        {
          return sendIntegrationFailure(reply, 400);
        }
        return sendIntegrationFailure(reply, 503);
      }
    }
  }
}
