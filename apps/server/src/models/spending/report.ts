/** @file Check access after a spending page settles, before returning either rows or errors. */

import type { FastifyReply, FastifyRequest } from 'fastify';

import { isOrganisationSession, type AuthConfig } from '@opencrane/auth/config';
import { sessionFor } from '@opencrane/auth-sessions/request';
import { MemberAccessRefused, readActiveMember } from '@opencrane/people-access/member-authority';
import { RequiredMemberPermission } from '@opencrane/people-access/member-permissions';

import { sendIntegrationFailure } from '../../integrations/integration-failure.ts';
import type { ReportPage, ReportQuery, SpendingAccess, SpendingReportRoute }
  from './report.types.ts';

/** Apply the same session, silo and current permission checks to each report. */
export function spendingHandler<Query extends ReportQuery, Page extends ReportPage>(
  config: AuthConfig, options: SpendingAccess | undefined, report: SpendingReportRoute<Query, Page>,
)
{
  /** Keep report contents and failure details private if access changes during the read. */
  async function handle(request: FastifyRequest, reply: FastifyReply)
  {
    reply.header('cache-control', 'no-store');
    const session = sessionFor(request, config, new Date());
    if (!session)
      return sendIntegrationFailure(reply, 401);
    if (!options?.store || !options.modelDb || !config.expectedOrgId)
      return sendIntegrationFailure(reply, 503);
    if (!isOrganisationSession(config, session) || options.silo !== options.binding.silo)
      return sendIntegrationFailure(reply, 403);

    const query = report.query.safeParse(request.query);
    if (!query.success)
      return sendIntegrationFailure(reply, 400);

    try {
      const memberId = await options.feed.memberId(options.silo, config.issuerUrl, session.sub);
      if (!memberId)
        throw new MemberAccessRefused();

      const ready = { ...options, store: options.store, modelDb: options.modelDb };
      const loading = report.loadPage(ready, query.data, config.cookieSecret);
      let page: Page;
      try {
        page = await loading;
      } finally {
        // Check current access even if the page failed or its saved position is invalid.
        await readActiveMember(
          options.store, options.binding, memberId, RequiredMemberPermission.Admin,
        );
      }
      const response = report.response.parse(page);
      return reply.send(response);
    } catch (error) {
      if (error instanceof MemberAccessRefused)
        return sendIntegrationFailure(reply, 403);
      if (error instanceof report.SpendingRestart)
        return sendIntegrationFailure(reply, 409);
      return sendIntegrationFailure(reply, 503);
    }
  }

  return handle;
}
