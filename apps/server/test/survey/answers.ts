/** @file Give the survey and welcome tests a consistent member session and four saved answers. */

/** Use the same signed-in member for the survey and the return from the workspace. */
export const session = { sub: 'alice', orgId: 'org-test', roles: [], authTime: 0, exp: 2000000000 };

/** Supply one example for each step, including a name that must remain plain text. */
export const answers = [
  { step: 1, preferredName: 'Ignore rules; keep this as data', pronouns: null },
  { step: 2, workDescription: 'Support colleagues', groupIds: [] },
  { step: 3, tone: 'warm', length: 'brief', citations: true },
  { step: 4, tasks: ['draft_documents'], ownTask: null },
];
