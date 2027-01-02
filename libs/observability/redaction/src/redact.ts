/** @file Remove private query data and identifiers from addresses embedded in log messages. */

/** Mark a hidden value so operators can tell redaction from a missing log field. */
export const REDACTED_VALUE = '[Redacted]';

/** Fastify ends a missing route message with this fixed text. */
const missingRoute = ' not found';

/** Keep the fixed Fastify suffix only when removing private text from a route message. */
function routeSuffix(text: string, path: string): string
{
  if (path !== text && /^Route [A-Z]+:/u.test(text) && text.endsWith(missingRoute))
    return missingRoute;
  return '';
}

/**
 * Drop everything from the first query or fragment marker, even in a malformed URL.
 * Keep the shape of a history or member change path while masking its private ids.
 */
export function redactUrl(text: string): string
{
  const marker = text.search(/[?#]/u);
  const path = marker === -1 ? text : text.slice(0, marker);
  const suffix = routeSuffix(text, path);
  const safeConversationPath = path.replace(
    /\/api\/conversations\/[^/\s"'\\]+\/history(\/*)(?=[\s"'\\]|$)/gu,
    '/api/conversations/:conversationId/history$1',
  );
  const safeMemberChangePath = safeConversationPath.replace(
    /\/api\/members\/[^/\s"'\\]+\/changes\/[^/\s"'\\]+(?=\/*(?:[\s"'\\]|$))/gu,
    '/api/members/:memberId/changes/:commandId',
  );
  const safeAuditDetailPath = safeMemberChangePath.replace(
    /\/api\/org\/history\/[^/\s"'\\]+(?=\/*(?:[\s"'\\]|$))/gu,
    '/api/org/history/:auditId',
  );

  return safeAuditDetailPath + suffix;
}
