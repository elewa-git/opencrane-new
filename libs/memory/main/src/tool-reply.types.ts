/** Private tools return the checked result without a second plain text copy. */
export type MemoryToolReply<Result> = {
  content: [];
  structuredContent: Result;
};
