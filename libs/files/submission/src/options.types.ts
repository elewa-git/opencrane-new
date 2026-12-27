/** @file Limit what file submission can ask of the event store, object store and scanner. */

import type { z } from 'zod';

import type { artifactListSchema, fileEvents, fileUploadedDataSchema } from '@opencrane/events-files';
import type { agentFileChangedDataSchema } from '@opencrane/events-files/changes';
import type { FileEventType } from '@opencrane/events-files/names';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { ScanVerdict } from '@opencrane/files-scanning/types';

/** Allow submission to store the checked bytes without access to downloads or deletion. */
export interface FileOptions
{
  /** Bind the object and scan result to the silo that accepted the request. */
  silo: string;
  /** Read the conversation history and record the upload outcome. */
  store: EventStore;
  /** Give submission write access to a single object at a time. */
  objects: {
    /** Save the bytes and their scan metadata under the supplied key. */
    putObject(bucket: string, key: string, bytes: Buffer, size: number,
      metadata: Record<string, string>): Promise<StoredObject>;
  };
  /** Return a way to check that the scan still applies when the file is recorded. */
  scan(bytes: Buffer, binding: { silo: string; fileId: string }):
    Promise<() => ScanVerdict | Promise<ScanVerdict>>;
}

/** Describe the storage acknowledgement received before recording an upload. */
interface StoredObject
{
  /** Identify the version of the bytes acknowledged by the object store. */
  etag: string;
  /** Record the version when the bucket retains older uploads. */
  versionId: string | null;
}

/** Require the server to supply an isolated format check before submission scans a file. */
export interface InspectedFileOptions extends FileOptions
{
  /** Resolve to the recognised media type or refuse an unsafe or unsupported file. */
  inspectFile(name: string, bytes: Buffer): Promise<string>;
}

type UploadedFile = z.infer<typeof fileUploadedDataSchema>;

/** Identify a member attachment, an assistant file or a captured screenshot before inspection. */
export interface UploadInput
{
  /** Reuse this key only for a retry of the same submission. */
  key: string;
  /** Match the claimed file name to the inspected content. */
  name: string;
  /** Supply the original bytes for inspection, scanning and storage. */
  bytes: Buffer;
  /** Bind an assistant's file to the turn that produced it. */
  turnId?: string;
  /** Identify the captured desktop and its dimensions. */
  screenshot?: NonNullable<UploadedFile['screenshot']>;
  /** Recheck access before saving a screenshot or another restricted upload. */
  checkAccess?: () => Promise<void>;
}

type FileSchema = (typeof fileEvents)[number]['dataSchema'] | typeof agentFileChangedDataSchema;

/** Validate the request against the registered file event before using any of its fields. */
export interface FileCommand
{
  /** Limit the command to this installation. */
  silo: string;
  /** Check this member's right to record the file. */
  memberId: string;
  /** Keep the same event id on every retry. */
  eventId: string;
  /** Select the event data schema that must accept the supplied fields. */
  type: typeof FileEventType[keyof typeof FileEventType];
  /** Accept incomplete input for validation. The command must reject it before reading history. */
  value: Partial<z.input<FileSchema>>;
  /** Confirm the caller can still submit the file immediately before appending. */
  checkAccess?: () => Promise<void>;
}

/** Describe the Computer's ordered list of files and refusals for a completed turn. */
export type Artifacts = ReturnType<typeof artifactListSchema.parse>;

/** Only a report containing a file name can supply bytes for publication. */
export type Artifact = Extract<Artifacts[number], {
  /** Use the reported file name for the attachment once its bytes match. */
  name: string;
}>;

/** Let Server publish a turn only when both file submission and Computer access are available. */
export type ArtifactPublication = {
  /** Check file access and save the result of the upload. */
  files?: FileOptions;
  /** Read the reported bytes from the Computer for the current turn. */
  readArtifact?: (artifact: Artifact) => Promise<Buffer>;
};

/** Tell the access check which rights this operation needs for the current conversation. */
export interface FileAccess
{
  /** Admit current participants where a private session allows them to receive a file. */
  allowParticipant?: boolean;
  /** Enforce the shared workspace restriction before submitting a file or receipt. */
  uploading?: boolean;
}

/** Identify one assistant file and its remaining allowance within the turn. */
export interface ArtifactSubmission
{
  /** Bind the upload to the member who requested the turn. */
  memberId: string;
  /** Identify the chat that will receive the file. */
  conversationId: string;
  /** Identify the turn that reported this file. */
  turnId: string;
  /** Reuse this id if a previous publication stopped after saving the upload. */
  key: string;
  /** Supply the Computer’s report of the file or its refusal. */
  artifact: Artifacts[number];
  /** Include the reported size of this file when deducting from the turn allowance. */
  remainingBytes: number;
}
