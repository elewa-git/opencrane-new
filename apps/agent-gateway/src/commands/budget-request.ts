/** @file Bound one private POST to Budget without sharing credentials between clients. */

import type { IncomingMessage } from 'node:http';
import { request } from 'node:https';

import {
  budgetCommandHost, budgetCommandTimeoutMs, budgetServiceName, usagePath,
  type budgetCommandTls, type checkBudgetWriter,
} from '@opencrane/budgets-commands/transport';
import type { budgetCommandPath } from '@opencrane/protocol-models-budgets';

const maximumPort = 65_535;

type Connection = ReturnType<typeof budgetCommandTls> & {
  checkServerIdentity: typeof checkBudgetWriter;
};
type Submission =
  | { path: typeof budgetCommandPath; body: Buffer; authorization: string }
  | { path: typeof usagePath; body: string };

/** Resolve one installation's writer address before accepting any requests. */
export function budgetRequest(port: number, namespace: string | undefined, unavailable: string)
{
  if (!Number.isInteger(port) || port < 1 || port > maximumPort)
    throw new Error(unavailable);
  const host = namespace === undefined ? budgetCommandHost : budgetServiceName(namespace);

  /** Keep the exact signed bytes on the command port and bearer credentials off usage requests. */
  function send(connection: Connection, submission: Submission)
  {
    const headers = { 'content-type': 'application/json' };
    const requestHeaders = submission.path === usagePath
      ? headers
      : { authorization: submission.authorization, ...headers };
    const options = {
      ...connection, host, port, method: 'POST', path: submission.path,
      agent: false as const, headers: requestHeaders,
      signal: AbortSignal.timeout(budgetCommandTimeoutMs),
    };
    const incoming = Promise.withResolvers<IncomingMessage>();
    const outgoing = request(options, incoming.resolve);
    outgoing.once('error', incoming.reject);
    outgoing.end(submission.body);
    return incoming.promise;
  }

  return send;
}
