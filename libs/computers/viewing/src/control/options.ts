export type StopInput = { computerId: string; generation: number; podUid: string;
  takeoverId: string; affectedTurnIds: string[] };
export type StopExecution = (input: StopInput) => Promise<unknown>;
