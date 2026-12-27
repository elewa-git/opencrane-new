/** @file Keep the provider's completed answer fields consistent in checks and personal replies. */

/** Identify the provider fields that prove a complete answer contains visible text. */
export const AnswerField = {
  /** Mark a message as the model's answer. */
  Assistant: 'assistant',
  /** Keep reasoning separate from visible output and tool calls. */
  Reasoning: 'reasoning',
  /** The provider finished the response. */
  Completed: 'completed',
  /** A message contains parts the member could read. */
  Message: 'message',
  /** Only a text part can demonstrate an answer to the test. */
  Text: 'output_text',
} as const;

/** Read provider events and send the checked subset to the member's computer. */
export const ResponseEvent = {
  /** Open the stream for a response id. */
  Created: 'response.created',
  /** Begin an item without accepting any tool arguments yet. */
  ItemAdded: 'response.output_item.added',
  /** Add visible text to the answer. */
  TextDelta: 'response.output_text.delta',
  /** Wait for the full item before checking function arguments. */
  FunctionDelta: 'response.function_call_arguments.delta',
  /** End function arguments without granting permission to run a tool. */
  FunctionDone: 'response.function_call_arguments.done',
  /** Wait for the full item before checking custom tool input. */
  CustomDelta: 'response.custom_tool_call_input.delta',
  /** End custom input without granting permission to run a tool. */
  CustomDone: 'response.custom_tool_call_input.done',
  /** Check the complete item before retaining a local tool call. */
  ItemDone: 'response.output_item.done',
  /** Require a matching model before releasing the assembled answer. */
  Completed: 'response.completed',
} as const;
