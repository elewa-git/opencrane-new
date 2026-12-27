/** @file Keep the provider's completed answer fields consistent in checks and personal replies. */

/** Identify the provider fields that prove a complete answer contains visible text. */
const AnswerField = {
  /** The provider finished the response. */
  Completed: 'completed',
  /** A message contains parts the member could read. */
  Message: 'message',
  /** Only a text part can demonstrate an answer to the test. */
  Text: 'output_text',
} as const;

export { AnswerField };
