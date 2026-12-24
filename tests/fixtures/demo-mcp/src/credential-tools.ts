/** @file Identify the caller of a demo tool and enforce the rights of that test account. */

import { z } from 'zod';

import {
  DemoFailure,
  type DemoAccount,
  type DemoCredentials,
  type RevisionHeader,
  type ToolArguments,
} from './demo.types.ts';
import {
  catalogue, checkRevision, createFixture, publicRevision, requestedSlot, revisionOf,
} from './tools.ts';

// The development stack imports this type alongside the account validator.
export type { DemoCredentials } from './demo.types.ts';

const accountNameLimit = 100;
const demoAccountSchema = z.strictObject({
  account: z.string().min(1).max(accountNameLimit),
  key: z.string().min(1),
  permitted: z.boolean(),
}) satisfies z.ZodType<DemoAccount>;

/** Require both test accounts before starting a listener that checks credentials. */
export const demoAccountsSchema = z.tuple([
  demoAccountSchema, demoAccountSchema,
]) satisfies z.ZodType<DemoCredentials['accounts']>;

const accountCheck = 'account';
const identityArguments = z.strictObject({
  check: z.literal(accountCheck).default(accountCheck),
});
const identityOutput = z.strictObject({ subject: z.string(), actedAs: z.string() });
const identityTool = {
  name: 'who_am_i',
  description: 'Return the synthetic account for this key.',
  inputSchema: z.toJSONSchema(identityArguments),
  outputSchema: z.toJSONSchema(identityOutput),
  annotations: {
    readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false,
  },
  _meta: {
    'io.opencrane/costCents': 0,
    'io.opencrane/review': {
      action: 'Check account',
      consequence: 'Read the account without changing it.',
      targetArgument: 'check',
      fields: ['check'],
      stepUp: false,
    },
  },
};

/** Include the acting account in both the advertised output and the reviewed revision. */
function withAccount(tool: typeof catalogue.tools[number])
{
  const original = tool.outputSchema;
  const outputSchema = {
    ...original,
    properties: { ...original.properties, actedAs: { type: 'string' } },
    required: [...(original.required ?? []), 'actedAs'],
  };
  return { ...tool, outputSchema };
}

type Quote = ReturnType<ReturnType<typeof createFixture>>['structuredContent'];
type AccountResult = z.infer<typeof identityOutput>
  | (Quote & { actedAs: string })
  | { reason: typeof DemoFailure.Permission; actedAs: string };

/** Return the same safe fields to callers using text or structured MCP replies. */
function result(structuredContent: AccountResult)
{
  const content = [{ type: 'text', text: JSON.stringify(structuredContent) }];
  const isError = 'reason' in structuredContent;
  return { content, structuredContent, isError };
}

/** Refuse ambiguous accounts before advertising tools with caller-specific results. */
export function credentialFixture(credentials: DemoCredentials)
{
  const accounts = demoAccountsSchema.parse(credentials.accounts);
  if (accounts[0].key === accounts[1].key || accounts[0].account === accounts[1].account)
    throw new Error(DemoFailure.Accounts);

  const tools = catalogue.tools.map(withAccount);
  const checkedTools = [...tools, identityTool];
  const revision = revisionOf(checkedTools);
  const fixture = createFixture();
  const checkedCatalogue = { ...catalogue, tools: checkedTools };
  return { catalogue: checkedCatalogue, call };

  /** Let the supplied key alone select the account and its rights for this call. */
  function call(
    name: string,
    args: ToolArguments,
    expected: RevisionHeader,
    authorization: string | undefined,
  )
  {
    checkRevision(expected, revision);
    const account = accounts.find(matching);
    if (!account)
      throw new Error(DemoFailure.Request);

    const actedAs = account.account;
    if (name === identityTool.name)
    {
      identityArguments.parse(args);
      return result({ subject: actedAs, actedAs });
    }
    if (!account.permitted)
    {
      requestedSlot(name, args);
      return result({ reason: DemoFailure.Permission, actedAs });
    }
    const response = fixture(name, args, publicRevision);
    return result({ ...response.structuredContent, actedAs });

    /** Keep the matching key local to this request. */
    function matching(candidate: DemoAccount)
    {
      return authorization === `Bearer ${candidate.key}`;
    }
  }
}
