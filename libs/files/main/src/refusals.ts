/** @file Give file operations one set of safe refusals and dependency errors. */
import { z } from 'zod';

import type { InspectionRefusal } from '@opencrane/files-inspection/refusal';

/** Explain why the member cannot complete this file request. */
export const FileRefusalKind = {
  /** Require a current member session before reading the upload. */
  Unauthenticated: 'unauthenticated',
  /** Keep an inaccessible conversation indistinguishable from a missing one. */
  Conversation: 'conversation_refused',
  /** Keep files private while several members use one workspace. */
  SharedWorkspace: 'team_files_refused',
  /** Reject a retry that would reuse an id for a different file. */
  ReusedId: 'id_reused',
  /** Stop an upload before it exceeds the size limit. */
  TooLarge: 'file_too_large',
  /** Decline content that failed inspection. */
  Unsupported: 'unsupported_file',
  /** Reject a malformed command before reading any private history. */
  InvalidRequest: 'invalid_request',
  /** Require the delivery receipt to agree with the saved upload. */
  Delivery: 'delivery_refused',
} as const;

/** Identify which service stopped the file operation. */
export const FileDependency = {
  /** The service could not read or store the file bytes. */
  ObjectStore: 'object_store',
  /** The service could not confirm a change to the conversation. */
  EventStore: 'event_store',
  /** A verified virus scan could not be obtained. */
  Scanner: 'scanner',
} as const;

type FileService = typeof FileDependency[keyof typeof FileDependency];

const fileRefusals = {
  [FileRefusalKind.Unauthenticated]: { statusCode: 401, message: 'Unauthenticated' },
  [FileRefusalKind.Conversation]: { statusCode: 403, message: 'Conversation refused' },
  [FileRefusalKind.SharedWorkspace]: {
    statusCode: 403,
    message: 'Uploads and attachments are unavailable while members share one workspace',
  },
  [FileRefusalKind.ReusedId]: { statusCode: 409, message: 'Id reused' },
  [FileRefusalKind.TooLarge]: {
    statusCode: 413,
    message: 'File too large. Maximum size is 20 MiB.',
  },
  [FileRefusalKind.Unsupported]: {
    statusCode: 415,
    message: 'Unsupported or unsafe file content',
  },
  [FileRefusalKind.InvalidRequest]: { statusCode: 400, message: 'Invalid request' },
  [FileRefusalKind.Delivery]: { statusCode: 403, message: 'File delivery refused' },
} as const;

type RefusalKind = keyof typeof fileRefusals;

/** Describe a refused request using the public status and message for its kind. */
export class FileRefusal extends Error
{
  /** Tell callers why the file request failed. */
  readonly kind: RefusalKind;
  /** Return the same HTTP status from each file route. */
  readonly statusCode: number;
  /** Include the safe inspection code when the contents failed a check. */
  readonly reason: InspectionRefusal['reason'] | undefined;

  /** Use the same public status and message wherever a file request is refused. */
  constructor(
    kind: RefusalKind,
    options?: ErrorOptions & { reason?: InspectionRefusal['reason'] },
  )
  {
    const refusal = fileRefusals[kind];
    super(refusal.message, options);
    this.name = 'FileRefusal';
    this.kind = kind;
    this.statusCode = refusal.statusCode;
    this.reason = options?.reason;
  }
}

/** Signal a temporary outage without exposing the service error to the member. */
export class FileUnavailable extends Error
{
  /** Identify the service whose operation could not complete. */
  readonly kind: FileService;
  /** Let Server distinguish an unavailable dependency from a refused request. */
  readonly statusCode = 503;

  /** Identify the unavailable service without exposing its private error. */
  constructor(kind: FileService, options?: ErrorOptions)
  {
    super('Dependency unavailable', options);
    this.name = 'FileUnavailable';
    this.kind = kind;
  }
}

/** Recognise transport errors that should report an unavailable dependency. */
export function isDependencyOutage(error: unknown)
{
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
): z.infer<Schema>
{
  try {
    return schema.parse(value);
  } catch (error) {
    if (error instanceof z.ZodError) {
      const cause = { cause: error };
      throw new FileRefusal(FileRefusalKind.InvalidRequest, cause);
    }
    throw error;
  }
}
