/** @file Select the model for an admitted task and prepare its request for the gateway. */

/** Match the proxy's response limit when checking and pricing a chat. */
export const chatOutputLimit = 2_000;

/** Send an ordinary model request through this gateway path. */
export const responsesPath = '/v1/responses';
/** Send requests charged to the member's ChatGPT plan through this gateway path. */
export const personalResponsesPath = '/personal' + responsesPath;

/** Read only a routing hint. Models verifies both passes and checks the saved payer. */
function gatewayPath(token: string) {
  const encoded = token.split('.')[1];
  if (!encoded) return responsesPath;
  const decoded = Buffer.from(encoded, 'base64url').toString('utf8');
  const claims: unknown = JSON.parse(decoded);
  if (claims && typeof claims === 'object' && 'useChatGptPlan' in claims &&
      claims.useChatGptPlan === true) {
    return personalResponsesPath;
  }
  return responsesPath;
}

/** Keep the proxy's output bound and build headers solely from the live thread grant. */
export function modelGatewayRequest(grant: { computer: string; token: string },
  thread: string, payload: Record<string, unknown>) {
  const path = gatewayPath(grant.token);
  const headers = { 'content-type': 'application/json', authorization: 'Bearer ' + grant.computer,
    'x-turn-token': grant.token, 'session-id': thread };
  const raw = JSON.stringify({ ...payload, max_output_tokens: chatOutputLimit });
  return { path, headers, raw };
}

/** Identify the ordinary conversation task in a turn request. */
export const chatTask = 'chat_turn';

const chatRationale = 'Complex tasks that also need to manage time and cost';

/** Select models by measured task success, latency and spend. */
export const taskRouting = {
  /** Use the conversational model when Server has admitted an ordinary assistant turn. */
  [chatTask]: { model: 'gpt-6.1-sol', reason: chatRationale },
  /** Use the strongest model for open questions that need broad context. */
  ambiguous_problem: { model: 'gpt-6-astra', reason: 'Ambiguous problems needing broad context' },
  /** Use the strongest model when the analysis must be exact. */
  deep_analysis: { model: 'gpt-6-astra', reason: 'Demanding analysis with exacting requirements' },
  /** Use the strongest model for large pieces of finished work. */
  ambitious_deliverable: { model: 'gpt-6-astra', reason: 'Ambitious projects needing complete results' },
  /** Use the smaller model when the task is clearly limited. */
  scoped_task: { model: 'gpt-6-luna', reason: 'Well-scoped problem-solving' },
  /** Use the smaller model to put incoming work in order. */
  triage: { model: 'gpt-6-luna', reason: 'Prioritising work with clear constraints' },
  /** Use the smaller model for work that runs often, to keep its cost down. */
  frequent_automation: { model: 'gpt-6-luna', reason: 'Frequent automation' },
  /** Use the smaller model to name a conversation. */
  conversation_title: { model: 'gpt-6-luna', reason: 'Short conversation titles' },
  /** Use the smaller model to sort an uploaded file and read out its details. */
  classify_upload: { model: 'gpt-6-luna', reason: 'Simple data extraction and classification' },
  /** Use the smaller model for short summaries. */
  summary: { model: 'gpt-6-luna', reason: 'Scoped summaries' },
} as const;
/** Name a task with a configured model. */
export type TaskKind = keyof typeof taskRouting;
/** Use the same task choice when requesting a model and checking its cost. */
export function modelForTask(task: string): string {
  const route = Object.entries(taskRouting).find(([kind]) => kind === task)?.[1];
  if (!route) throw new Error('Unknown task kind');
  return route.model;
}
