/** @file Give file operations one set of safe refusals and dependency errors. */
import type { z } from 'zod';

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

/** Tell a file client why it did not receive the requested list, download or upload receipt. */
export const FileReplyStatus = {
  /** Wait for the file list to include the latest recorded upload. */
  Applying: 'applying',
  /** Only the creator can learn that a requested path is missing. */
  NotFound: 'not_found',
  /** The request did not pass the file or permission checks. */
  Refused: 'refused',
  /** Server could not reach one of the required services. */
  Unavailable: 'unavailable',
  /** Hide private details when Server cannot finish the request. */
  Failed: 'failed',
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

const outageCodes = new Set([
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ServiceUnavailable',
  'SlowDown',
  'RequestTimeout',
]);

/** Recognise transport errors that should report an unavailable dependency. */
export function isDependencyOutage(error: Error)
{
  if ('code' in error && typeof error.code === 'string' && outageCodes.has(error.code)) {
    return true;
  }
  return 'statusCode' in error && error.statusCode === 503;
}

/** Return the checked file fields or refuse the request with its validation error as the cause. */
export function parseFileInput<Value extends string | object>(
  checked: z.ZodSafeParseResult<Value>,
): Value
{
  if (checked.success) {
    return checked.data;
  }
  const options = { cause: checked.error };
  throw new FileRefusal(FileRefusalKind.InvalidRequest, options);
}
