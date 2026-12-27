/** Bind the stop request to the exact computer, operation and set of running turns. */
export type StopInput = {
  computerId: string;
  generation: number;
  podUid: string;
  takeoverId: string;
  affectedTurnIds: string[];
};

/** Preserve the parsed reply. Only the strict receipt check can give its fields a type. */
export type StopReply = string | number | boolean | null | object;

/** The bridge checks the connection and time limit again before using this reply. */
export type StopExecution = (input: StopInput) => Promise<StopReply>;
