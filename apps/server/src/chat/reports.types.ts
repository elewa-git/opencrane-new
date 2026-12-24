import type { ArtifactPublication } from '@opencrane/files-submission/assistant-file';

/** Identify the authenticated computer and the file service available on this connection. */
export type ReportContext = ArtifactPublication & {
  silo: string;
  computerId: string;
  assistantId: string;
};
