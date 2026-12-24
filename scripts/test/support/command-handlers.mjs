/** @file Describe the two Server readers that moved their command checks to Protocol. */

/** Pin the four reads used to check and remove a member. */
export const removalTransfer = {
  previous: 'apps/server/src/members/removal.ts',
  reader: 'libs/people/main/src/membership/removal.ts',
  count: 4,
  previousImport: "import { recordIdSchema } from '@opencrane/events';",
  commandImport: "import { memberRemovalCommandSchema as removalBody } from '@opencrane/protocol';",
  folder: 'libs/protocol/main/src',
  packageName: '@opencrane/protocol',
  file: 'members.ts',
  ids: "import { welcomeStartedDataSchema } from '@opencrane/events';\n" +
    "import { recordIdSchema } from '@opencrane/events-fields/ids';",
  schema: 'const removalBody = z.object({ commandId: recordIdSchema }).strict();',
  publish: 'export { removalBody as memberRemovalCommandSchema };',
  barrel: "export { memberRemovalCommandSchema, type MemberRemovalReceipt } from './members.ts';",
};

/** Pin the single read used to start or answer a welcome. */
export const welcomeTransfer = {
  previous: 'apps/server/src/onboarding/welcome.ts',
  reader: 'libs/agents/personal/onboarding/src/welcome/welcome.ts',
  count: 1,
  previousImport: "import { idSchema, MemberRefusal } from '../members/guard.ts';",
  commandImport: `import { MemberRefusal } from '@opencrane/people/member-refusal';
import { welcomeCommandSchema as inputSchema, type welcomeStartSchema as start,
  type welcomeAnswerSchema as answer } from '@opencrane/protocol-agents-welcome/commands';`,
  folder: 'libs/protocol/agents/welcome/src',
  packageName: '@opencrane/protocol-agents-welcome',
  file: 'welcome-commands.ts',
  ids: "import { chatIdSchema as idSchema } from '@opencrane/events-conversations/ids';",
  schema: `const common = { commandId: idSchema };
const start = z.strictObject(common);
const answer = z.strictObject(common);
const inputSchema = z.union([start, answer]);`,
  publish: `export { start as welcomeStartSchema, answer as welcomeAnswerSchema,
  inputSchema as welcomeCommandSchema };`,
  barrel: `export { welcomeStartSchema, welcomeAnswerSchema, welcomeCommandSchema }
  from './welcome-commands.ts';`,
};
