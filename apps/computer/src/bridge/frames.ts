/** @file Name the requests and replies exchanged with Server on the Computer socket. */

/** Keep routine preparation separate from permission to start a turn. */
export const RoutineFrame = {
  /** Reserve an isolated process for one forthcoming turn. */
  Prepare: 'routine_prepare',
  /** Tell Server which thread the matching turn must use. */
  Prepared: 'routine_prepared',
  /** Leave unrelated conversations running when a reservation fails. */
  Refused: 'routine_prepare_refused',
} as const;

/** Route Server requests and private turn replies on the Computer socket. */
export const BridgeFrame = {
  /** Restart delivery of reports from the last confirmed position. */
  Resume: 'resume',
  /** Confirm one report so another may be delivered. */
  Acknowledge: 'ack',
  /** Start the admitted turn after resuming report delivery. */
  Turn: 'turn',
  /** Interrupt the matching turn. */
  Stop: 'stop',
  /** Request part of a file produced by a turn. */
  ReadArtifact: 'artifact_read',
  /** Return a requested chunk of the file at its original offset. */
  ArtifactChunk: 'artifact_chunk',
  /** Confirm removal of private output for the interrupted thread. */
  OutputCleared: 'private_output_cleared',
} as const;

/** Withhold all file packet types when the Computer stops accepting new work. */
export const fileFramePrefix = 'file_';
