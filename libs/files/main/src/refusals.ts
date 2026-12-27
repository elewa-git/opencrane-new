/** @file Give file operations one set of safe refusals and dependency errors. */
import { z } from 'zod';
import type { InspectionRefusal } from '@opencrane/files-inspection/refusal';

/** Refuse access without revealing whether a requested file exists. */
export const conversationRefused = 'conversation_refused';

/** Reject a retry when the same file id already names a different submission. */
export const fileIdReused = 'id_reused';

const fileRefusals = {
  unauthenticated: { statusCode: 401, message: 'Unauthenticated' },
  [conversationRefused]: { statusCode: 403, message: 'Conversation refused' },
  team_files_refused: { statusCode: 403,
    message: 'Uploads and attachments are unavailable while members share one workspace' },
  [fileIdReused]: { statusCode: 409, message: 'Id reused' },
  file_too_large: {
    statusCode: 413,
    message: 'File too large. Maximum size is 20 MiB.',
  },
  unsupported_file: { statusCode: 415, message: 'Unsupported or unsafe file content' },
  invalid_request: { statusCode: 400, message: 'Invalid request' },
  delivery_refused: { statusCode: 403, message: 'File delivery refused' },
} as const;

type FileRefusalKind = keyof typeof fileRefusals;

// Keep file upload refusal messages together in this module.
/** Describe a refused request using the public status and message for its kind. */
export class FileRefusal extends Error {
  /** Tell callers why the file request failed. */
  readonly kind: FileRefusalKind;
  /** Return the same HTTP status from each file route. */
  readonly statusCode: number;
  /** Include the safe inspection code when the contents failed a check. */
  readonly reason: InspectionRefusal['reason'] | undefined;

  /** Use the same public status and message wherever a file request is refused. */
  constructor(
    kind: FileRefusalKind,
    options?: ErrorOptions & { reason?: InspectionRefusal['reason'] },
  ) {
    const refusal = fileRefusals[kind];
    super(refusal.message, options);
    this.name = 'FileRefusal';
    this.kind = kind;
    this.statusCode = refusal.statusCode;
    this.reason = options?.reason;
  }
}

/** Signal a temporary outage without exposing the service error to the member. */
export class FileUnavailable extends Error {
  /** Identify the service whose operation could not complete. */
  readonly kind: 'object_store' | 'event_store' | 'scanner';
  /** Let Server distinguish an unavailable dependency from a refused request. */
  readonly statusCode = 503;

  /** Identify the unavailable service without exposing its private error. */
  constructor(kind: 'object_store' | 'event_store' | 'scanner', options?: ErrorOptions) {
    super('Dependency unavailable', options);
    this.name = 'FileUnavailable';
    this.kind = kind;
  }
}

/** Recognise transport errors that should report an unavailable dependency. */
export function isDependencyOutage(error: unknown) {
  if (!(error instanceof Error)) {
    return false;
  }
  if ('code' in error) {
    switch (error.code) {
      case 'ECONNREFUSED':
      case 'ETIMEDOUT':
      case 'ServiceUnavailable':
      case 'SlowDown':
      case 'RequestTimeout':
        return true;
    }
  }
  return 'statusCode' in error && error.statusCode === 503;
}

/** Turn invalid file input into a consistent refusal and keep unexpected errors intact. */
export function parseFileInput<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
): z.infer<Schema> {
  try {
    return schema.parse(value);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const cause = { cause: error };
      throw new FileRefusal('invalid_request', cause);
    }
    throw error;
  }
}
