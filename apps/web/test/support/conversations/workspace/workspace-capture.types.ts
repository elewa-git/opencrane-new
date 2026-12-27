import type { ComponentFixture } from '@angular/core/testing';
import type { chatFeedSchema } from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import type { chatGroupSnapshotSchema } from '@opencrane/protocol-chat-participants';
import type { ChatContext } from '@opencrane/protocol-chat-context/types';
import type { chatListSchema } from '@opencrane/protocol-chat-directory';
import type { ApprovalPage } from '@opencrane/protocol-tools-approvals/types';
import type { appendReceiptSchema } from '@opencrane/protocol-record-receipts';
import type { sessionIdentitySchema } from '@opencrane/protocol-identity-sessions';
import type { z } from 'zod';
import type { Mock } from 'vitest';
import type { WorkspaceComponent } from '../../../../src/app/features/conversations/workspace/workspace.component';
import type { SocketLike } from '../../../../state/connection/websocket.types';
import type { readWorkspacePost } from './workspace-command.validator';

/** Keep only commands accepted by their workspace route. */
export type WorkspacePost = ReturnType<typeof readWorkspacePost>;

/** Hold the controls for one mounted workspace and its captured requests. */
export interface CaptureWorkspace {
  fixture: ComponentFixture<WorkspaceComponent>;
  root: HTMLElement;
  calls: string[];
  postBodies: WorkspacePost[];
  socket: SocketLike;
  socketFactory: Mock<() => SocketLike>;
  setReply(status: number): void;
  denyFeedRead(): void;
  setMessageStatus(status: number): void;
  setStopResponse(response: Promise<Response>): void;
  confirmPendingMessage(): void;
  rows: ChatRow[];
}

/** Describe the saved rows and the download action they should permit. */
export interface DownloadScenario {
  name: string;
  expectedVisible: boolean;
  rows: ChatRow[];
}

/** Accept only the identities, setup, sessions, group and history replies used in chat tests. */
export type WorkspaceReadReply =
  | z.output<typeof sessionIdentitySchema>
  | ChatContext
  | z.output<typeof chatListSchema>
  | z.output<typeof chatGroupSnapshotSchema>
  | z.output<typeof chatFeedSchema>;

/** Include successful writes and empty fallbacks for the welcome and plan fixtures. */
export type WelcomeWorkspaceReply =
  | WorkspaceReadReply
  | ApprovalPage
  | z.output<typeof appendReceiptSchema>
  | Record<string, never>;

/** Keep the original status-only reply distinct from a confirmed write. */
export type PrivateReplyFixtureResponse =
  | WorkspaceReadReply
  | Pick<z.output<typeof appendReceiptSchema>, 'status'>;
