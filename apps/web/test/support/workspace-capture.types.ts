import type { ComponentFixture } from '@angular/core/testing';
import type { ChatRow } from '@opencrane/protocol';
import type { Mock } from 'vitest';
import type { Workspace } from '../../src/app/chat/workspace';
import type { SocketLike } from '../../state/connection/socket-factory';
import type { readWorkspacePost } from './workspace-command.validator';

/** Keep only commands accepted by their workspace route. */
export type WorkspacePost = ReturnType<typeof readWorkspacePost>;

/** Hold the controls for one mounted workspace and its captured requests. */
export interface CaptureWorkspace {
  fixture: ComponentFixture<Workspace>;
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
