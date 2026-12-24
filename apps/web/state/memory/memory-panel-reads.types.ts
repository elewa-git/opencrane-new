import type { ReadableMemoryDetail } from '@opencrane/protocol-memory-reads/types';

/** A missing fact has no displayable text. An unavailable read may still recover. */
export type DetailRead =
  | { kind: 'ok'; detail: ReadableMemoryDetail }
  | { kind: 'access' }
  | { kind: 'missing'; reason: string }
  | { kind: 'unavailable' };

/** Only a validated success carries the body expected by the caller. */
export type JsonRead<Body> =
  | { kind: 'ok'; body: Body }
  | { kind: 'access' }
  | { kind: 'invalid' }
  | { kind: 'conflict' }
  | { kind: 'unavailable' };

export type ApplyingRead = { kind: 'applying'; retryAfterMs: number };
