/** @file Match visible files to the current chat and resolve uncertain screenshot requests. */

import { computed, signal } from '@angular/core';

import {
  isAgentTurn,
} from '../../conversations/turns/chat-state';
import type { ChatAttachment } from '../records/attachment.types';
import { rejectedScreenshotIds } from '../records/saved-upload';
import type { Turn } from '../../conversations/turns/chat-state.types';
import {
  attachmentForPath, capturedByLine, hasTranscriptScreenshot, isOwnedAgentFile,
  isScreenshotAttachment, screenshotFacts, screenshotIdFromFile,
} from '../file-presentation';
import { captureView, type ScreenshotCaptureStore } from '../screenshots/screenshot-capture.store';
import {
  CapturePhase, FileCreator, type ScreenshotCreator,
} from '../screenshots/screenshot-capture.types';
import type { WorkspaceFileSession } from './workspace-files.types';

/** Exclude tool output and screenshots from the list of member uploads. */
function isMemberUpload(file: ChatAttachment): boolean
{
  return !file.screenshot && !file.turnId;
}

/** Keep the order of file paths within an assistant's reply. */
function replyFiles(turn: Turn): string[]
{
  return turn.files;
}

/** Follow the files and capture requests of one workspace as its selected session changes. */
export class WorkspaceFilesStore
{
  private readonly chat: WorkspaceFileSession;
  private readonly capture: ScreenshotCaptureStore;
  private readonly isClosedConversation: () => boolean;
  private readonly showFiles: () => void;
  private readonly checking = signal(false);

  /** Keep the list of screenshots in the same order as the saved attachments. */
  readonly screenshots = computed(this.screenshotFiles.bind(this));
  /** Show ordinary uploads separately from screenshots and generated files. */
  readonly uploads = computed(this.memberUploads.bind(this));
  private readonly screenshotIds = computed(this.screenshotFileIds.bind(this));
  private readonly rejectedIds = computed(this.rejectedScreenshots.bind(this));
  /** Present the result of the current request alongside the latest saved files. */
  readonly captureViewModel = computed(this.capturePresentation.bind(this));
  /** Let both views indicate that a capture check is already running. */
  readonly statusChecking = this.checking.asReadonly();
  /** Keep the first occurrence of each generated path in conversation order. */
  readonly files = computed(this.assistantFiles.bind(this));
  /** Offer inline links only to files the reader can preview. */
  readonly readableFiles = computed(this.publishedFiles.bind(this));

  /** Use the workspace's own capture request, closed state and Files tab. */
  constructor(
    chat: WorkspaceFileSession,
    capture: ScreenshotCaptureStore,
    isClosedConversation: () => boolean,
    showFiles: () => void,
  )
  {
    this.chat = chat;
    this.capture = capture;
    this.isClosedConversation = isClosedConversation;
    this.showFiles = showFiles;
  }

  /** Disable duplicate actions while sending or checking a request. */
  captureBusy(): boolean
  {
    return this.capture.state().phase === CapturePhase.Saving || this.statusChecking();
  }

  /** Check a lost reply before starting a new screenshot. */
  captureCanStart(): boolean
  {
    const state = this.capture.state();
    return state.phase !== CapturePhase.Unknown || Boolean(state.checkedAt);
  }

  /** Request a new screenshot only while the conversation remains open. */
  async startCapture(): Promise<void>
  {
    if (this.isClosedConversation())
      return;
    await this.capture.start(this.chat.selected(), this.screenshotIds());
    await this.chat.refresh();
  }

  /** Let the capture request decide whether the original command can be repeated. */
  async repeatCapture(): Promise<void>
  {
    if (this.isClosedConversation())
      return;
    await this.capture.repeat(this.chat.selected(), this.screenshotIds());
    await this.chat.refresh();
  }

  /** Read the conversation once without posting again. Open Files only after a successful read. */
  async checkCaptureStatus(): Promise<void>
  {
    const state = this.capture.state();
    if (state.phase !== CapturePhase.Unknown || this.statusChecking())
      return;
    this.checking.set(true);
    try
    {
      const readSucceeded = await this.chat.refresh();
      if (!readSucceeded)
      {
        this.capture.markCheckFailed(state.startedAt);
        return;
      }
      this.capture.markChecked(state.startedAt);
      this.showFiles();
    }
    finally
    {
      this.checking.set(false);
    }
  }

  /** Hide denied results and refusals that the transcript already shows. */
  showCaptureLine(): boolean
  {
    const state = this.capture.state();
    const model = this.captureViewModel();
    if (!model || this.chat.denied())
      return false;
    if (state.phase === CapturePhase.Rejected)
    {
      const rejected = this.rejectedIds();
      return !rejected.includes(state.fileId);
    }
    return true;
  }

  /** Keep the announcement for a saved screenshot without showing a second card. */
  captureLineVisuallyHidden(): boolean
  {
    const state = this.capture.state();
    return state.phase === CapturePhase.Saved
      && hasTranscriptScreenshot(state.fileId, this.screenshots(), this.chat.turns());
  }

  /** Check an uncertain result and retry a failure only if the same request is safe. */
  captureAction(): void
  {
    if (this.isClosedConversation())
      return;
    const model = this.captureViewModel();
    if (model?.kind === CapturePhase.Unknown)
    {
      void this.checkCaptureStatus();
      return;
    }
    if (model?.kind === CapturePhase.Failed && model.safeToRetry)
      void this.repeatCapture();
  }

  /** Read attachment details only from this chat's visible records. */
  attachment(path: string)
  {
    return attachmentForPath(path, this.chat.attachments());
  }

  /** Show capture details only to the person who requested the screenshot. */
  capturedLine(file: ChatAttachment): string
  {
    const facts = screenshotFacts(file);
    if (!facts)
      return 'Saved';
    return capturedByLine(this.capturedBy(file), facts);
  }

  /** Never identify the reader as the sender of someone else's screenshot. */
  screenshotCreator(path: string): ScreenshotCreator
  {
    return this.capturedBy(this.attachment(path));
  }

  /** Show downloads to the uploader, or to session members for a screenshot. */
  canDownload(path: string): boolean
  {
    const file = this.attachment(path);
    return !!file && (!!file.screenshot || file.uploadedBy === this.chat.memberId());
  }

  /** Require a saved attachment and allow generated files for the conversation creator. */
  canDownloadPreview(path: string): boolean
  {
    if (!this.attachment(path))
      return false;
    const ownedAgentFile = isOwnedAgentFile(
      path, this.files(), this.chat.selected(), this.chat.conversations(), this.chat.memberId());
    return this.canDownload(path) || ownedAgentFile;
  }

  /** Compare the saved uploader with the current reader before choosing a label. */
  private capturedBy(file: ChatAttachment | undefined): ScreenshotCreator
  {
    if (file?.uploadedBy === this.chat.memberId())
      return FileCreator.You;
    return FileCreator.Participant;
  }

  /** Read each saved path once, even if the assistant mentioned it in several turns. */
  private assistantFiles(): string[]
  {
    const turns = this.chat.turns();
    const replies = turns.filter(isAgentTurn);
    const paths = replies.flatMap(replyFiles);
    const uniquePaths = new Set(paths);
    return Array.from(uniquePaths);
  }

  /** Match the paths referenced in assistant replies with files available to this reader. */
  private publishedFiles(): string[]
  {
    const files = this.files();
    const canDownload = this.canDownloadPreview.bind(this);
    return files.filter(canDownload);
  }

  /** List uploads that a member attached directly to the conversation. */
  private memberUploads()
  {
    const attachments = this.chat.attachments();
    return attachments.filter(isMemberUpload);
  }

  /** Match screenshots by their capture details. */
  private screenshotFiles()
  {
    const attachments = this.chat.attachments();
    return attachments.filter(isScreenshotAttachment);
  }

  /** Let the capture request distinguish a new save from an existing screenshot. */
  private screenshotFileIds()
  {
    const screenshots = this.screenshots();
    return screenshots.map(screenshotIdFromFile);
  }

  /** Match the browser's rejection against refusals visible in this session. */
  private rejectedScreenshots()
  {
    return rejectedScreenshotIds(this.chat.rows());
  }

  /** Use the saved capture time once the corresponding attachment is available. */
  private capturePresentation()
  {
    return captureView(this.capture.state(), this.chat.attachments());
  }
}
