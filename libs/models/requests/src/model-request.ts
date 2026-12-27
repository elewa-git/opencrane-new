/** @file Check streaming model requests and the local tools available for the next turn. */

import { z } from 'zod';

import { models } from '@opencrane/models-pricing';
import { messageJsonSchema } from '@opencrane/protocol-json';

import { chatOutputLimit } from '@opencrane/models-routing';
import { AnswerField } from './response-values.ts';

/** Match a model's local tool call to a tool offered on this request. */
export const ToolKind = {
  /** Offer a function with a JSON schema for its arguments. */
  Function: 'function',
  /** Offer a custom tool whose input follows a grammar. */
  Custom: 'custom',
  /** Limit a tool name to this group. */
  Namespace: 'namespace',
  /** Add tools in a developer message. */
  Additional: 'additional_tools',
  /** Supply the arguments for a function. */
  FunctionCall: 'function_call',
  /** Supply the input text for a custom tool. */
  CustomCall: 'custom_tool_call',
} as const;

const minimumOutputTokens = 16;
const maximumNamespaceLength = 200;
const maximumCacheKeyLength = 200;
const maximumIncludes = 1;
const customResult = 'custom_tool_call_output';
const functionResult = 'function_call_output';
const reasoningSummary = 'summary_text';
const reasoningText = 'reasoning_text';
const grammarFormat = 'grammar';
const grammarSyntax = 'lark';
const Sender = { User: 'user', System: 'system', Developer: 'developer' } as const;
const reasoningContext = 'all_turns';
const automatic = 'auto';
const encryptedReasoning = 'reasoning.encrypted_content';
const defaultService = 'default';

/** Keep retired models out of the supported request choices. */
function isActive(model: (typeof models)[number])
{
  return !model.retired;
}

/** Select the identifier used to validate an incoming model request. */
function modelId(model: (typeof models)[number])
{
  return model.id;
}

const activeModels = models.filter(isActive);
const activeModelIds = activeModels.map(modelId);

const text = z.string();
const flag = z.boolean();
const nullableText = text.nullable();
const textKinds = ['input_text', AnswerField.Text] as const;
const textContent = z.strictObject({ type: z.enum(textKinds), text });
const content = z.union([text, z.array(textContent)]);
const messageKind = z.literal(AnswerField.Message);
const roles = [Sender.User, AnswerField.Assistant, Sender.System, Sender.Developer] as const;
const phases = ['commentary', 'final_answer'] as const;
const phase = z.enum(phases);
const nullablePhase = phase.nullable();
const message = z.strictObject({
  type: messageKind.optional(),
  id: nullableText.optional(),
  role: z.enum(roles),
  content,
  phase: nullablePhase.optional(),
});

const summary = z.strictObject({ type: z.literal(reasoningSummary), text });
const reasoning = z.strictObject({ type: z.literal(reasoningText), text });
const reasoningItems = z.array(reasoning);
const nullableItems = reasoningItems.nullable();
const itemStates = ['in_progress', AnswerField.Completed, 'incomplete'] as const;
const itemStatus = z.enum(itemStates);
const reasoningItem = z.strictObject({
  type: z.literal(AnswerField.Reasoning),
  id: text,
  summary: z.array(summary),
  encrypted_content: nullableText.optional(),
  content: nullableItems.optional(),
  status: itemStatus.optional(),
});

const functionTool = z.strictObject({
  type: z.literal(ToolKind.Function),
  name: text,
  description: text.optional(),
  parameters: z.record(text, messageJsonSchema),
  strict: flag.optional(),
});
const format = z.strictObject({
  type: z.literal(grammarFormat),
  syntax: z.literal(grammarSyntax),
  definition: text,
});
const customTool = z.strictObject({
  type: z.literal(ToolKind.Custom),
  name: text,
  description: text.optional(),
  format,
});
const tool = z.union([functionTool, customTool]);
const namespace = z.strictObject({
  type: z.literal(ToolKind.Namespace),
  name: text,
  description: text.optional(),
  tools: z.array(tool),
});
const localTool = z.union([tool, namespace]);
const tools = z.array(localTool);
const additionalTools = z.strictObject({
  type: z.literal(ToolKind.Additional),
  id: text,
  role: z.literal(Sender.Developer),
  tools,
});

const namespaceName = text.max(maximumNamespaceLength);
const callFields = {
  call_id: text, name: text, namespace: namespaceName.optional(), id: text.optional(),
};
const functionCall = z.strictObject({
  ...callFields, type: z.literal(ToolKind.FunctionCall), arguments: text,
});
const customCall = z.strictObject({
  ...callFields, type: z.literal(ToolKind.CustomCall), input: text,
  status: itemStatus.optional(),
});

/** Check a model's request to run a local function or a custom tool before saving its receipt. */
export const localCall = z.discriminatedUnion('type', [functionCall, customCall]);

const outputFields = { call_id: text, output: content, id: text.optional() };
const customOutput = z.strictObject({ type: z.literal(customResult), ...outputFields });
const functionOutput = z.strictObject({ type: z.literal(functionResult), ...outputFields });
const inputItem = z.union([
  message, additionalTools, reasoningItem, localCall, customOutput, functionOutput,
]);

const tokens = z.int();
const outputBudget = tokens.min(minimumOutputTokens);
const verbosityLevels = ['low', 'medium', 'high'] as const;
const effortLevels = ['minimal', ...verbosityLevels] as const;
const summaries = [automatic, 'concise', 'detailed'] as const;
const effort = z.enum(effortLevels);
const summaryStyle = z.enum(summaries);
const context = z.literal(reasoningContext);
const reasoningOptions = z.strictObject({
  effort: effort.optional(), summary: summaryStyle.optional(), context: context.optional(),
});
const answerOptions = z.strictObject({ verbosity: z.enum(verbosityLevels) });
const answerCount = z.literal(1);
const toolChoice = z.literal(automatic);
const includeFields = z.array(z.literal(encryptedReasoning));
const includes = includeFields.max(maximumIncludes);
const cacheKey = text.max(maximumCacheKeyLength);
const metadata = z.record(text, text);
const noStorage = z.literal(false);
const service = z.literal(defaultService);

/** Accept one bounded reply from an active model, with no upstream storage or paid tools. */
export const requestSchema = z.strictObject({
  model: z.enum(activeModelIds),
  stream: z.literal(true),
  input: z.union([text, z.array(inputItem)]),
  instructions: text.optional(),
  max_output_tokens: outputBudget.max(chatOutputLimit),
  n: answerCount.optional(),
  tools: tools.optional(),
  reasoning: reasoningOptions.optional(),
  text: answerOptions.optional(),
  tool_choice: toolChoice.optional(),
  parallel_tool_calls: flag.optional(),
  include: includes.optional(),
  prompt_cache_key: cacheKey.optional(),
  client_metadata: metadata.optional(),
  store: noStorage.optional(),
  service_tier: service.optional(),
});

/**
 * Serialise a streaming request checked by requestSchema for the member's ChatGPT plan.
 * Keep the proxy's output bound on the original request for organisation spending checks.
 */
export function chatGptRequestBody(checked: z.infer<typeof requestSchema>)
{
  const { max_output_tokens, ...body } = checked;
  return JSON.stringify({ ...body, store: false });
}
