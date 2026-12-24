/** @file Read the model and context supplied when Server grants a Computer turn. */

import type { Grant } from './runner.types.ts';

/** Read the grant associated with a Server acknowledgement. */
export function readAcknowledgedGrant(value: Record<string, unknown>,
  token: string, expiresAt: number): Grant | Error {
  const model = value['model'];
  if (model !== undefined && (typeof model !== 'string'
    || !/^[\w.-]{1,200}$/u.test(model))) {
    return new Error('Invalid turn model');
  }
  return { token, expiresAt, context: value['context'], model, initialInput: value['initialInput'] };
}
