/** @file Track a screenshot request until the member knows whether it was saved. */

import { Injectable, signal, type OnDestroy } from '@angular/core';
import { viewRequestHeader, viewRequestMarker } from '@opencrane/protocol-computers-viewing/values';
import { fileUploadReceiptSchema } from '@opencrane/protocol-record-receipts';
import type { ChatAttachment } from '../records/attachment.types.ts';
import { utcDateTime } from '../../presentation';
import type { PresentationState } from '../../../src/app/core/presentation.types';
import {
  CaptureNotice, CapturePhase, type CaptureState, type CaptureViewModel,
} from './screenshot-capture.types';

const noRejectionReference = '';
const createdStatus = 201;
const captureDeadlineMs = 90_000;
// A rejected screenshot may still have an id for its refusal in the timeline.
const rejectedFileSchema = fileUploadReceiptSchema.pick({ fileId: true });

/** Explain why a repeat can point to a file that is already in the conversation. */
const repeatedCapture = {
  message: 'Screenshot already saved',
  detail: 'The repeated request returned the same file.',
};
const newCapture = {
  message: 'Screenshot saved',
  detail: 'It is in this conversation and in Files.',
};
const newAttempt = 'Take a new screenshot to try again.';
const signInAgain = 'Sign in again to take screenshots.';
const checkFiles = 'If you can still open this chat, check Files for the screenshot.';
const uncertainCapture = 'Screenshot outcome unknown';
const FAILED_SCREENSHOT_DETAIL = 'The server reported that it could not save the screenshot. '
  + 'Trying again repeats the same request, so it cannot make a second copy.';
const UNKNOWN_SCREENSHOT_DETAIL = "We couldn't tell whether it was recorded. "
  + 'Check its status before sending again. Reference:';

/** Keep the request key for a safe repeat when the screenshot reply goes missing. */
@Injectable()
export class ScreenshotCaptureStore implements OnDestroy
{
  private readonly current = signal<CaptureState>({ phase: CapturePhase.Idle });

  /** Report the current capture while ignoring late replies from a previous conversation. */
  readonly state = this.current.asReadonly();
  private abort = new AbortController();
  private requestNumber = 0;

  /** Begin a new capture unless a previous request is still waiting for a check. */
  async start(conversationId: string, knownScreenshotIds: string[]): Promise<void>
  {
    const state = this.state();
    if (state.phase === CapturePhase.Saving)
      return;
    if (state.phase === CapturePhase.Unknown && !state.checkedAt)
      return;
    const commandId = crypto.randomUUID();
    await this.send(commandId, conversationId, knownScreenshotIds);
  }

  /** Reuse the command id only after a recoverable failure or a status check. */
  async repeat(conversationId: string, knownScreenshotIds: string[]): Promise<void>
  {
    const state = this.state();
    if (state.phase === CapturePhase.Saving)
      return;
    if (state.phase === CapturePhase.Unknown && !state.checkedAt)
      return;
    if (state.phase === CapturePhase.Unknown || (state.phase === CapturePhase.Failed && state.sameKeyRetry)) {
      await this.send(state.commandId, conversationId, knownScreenshotIds);
    }
  }

  /** Offer a repeat only for the request whose file list was checked. */
  markChecked(startedAt: string): void
  {
    const state = this.state();
    if (state.phase === CapturePhase.Unknown && state.startedAt === startedAt) {
      const checkedState = { ...state, checkedAt: new Date().toISOString() };
      delete checkedState.checkFailedAt;
      this.current.set(checkedState);
    }
  }

  /** Keep repeat unavailable when the file list could not be read. */
  markCheckFailed(startedAt: string): void
  {
    const state = this.state();
    if (state.phase === CapturePhase.Unknown && state.startedAt === startedAt) {
      const failedState = { ...state, checkFailedAt: new Date().toISOString() };
      delete failedState.checkedAt;
      this.current.set(failedState);
    }
  }

  /** Cancel the active capture and ignore any late reply. */
  reset(): void
  {
    this.requestNumber++;
    this.abort.abort();
    this.abort = new AbortController();
    this.current.set({ phase: CapturePhase.Idle });
  }

  /** Cancel outstanding work when its owner leaves the page. */
  ngOnDestroy(): void
  {
    this.reset();
  }

  /** Save the current screenshot and retain its reference if the reply is lost. */
  private async send(
    commandId: string,
    conversationId: string,
    knownScreenshotIds: string[],
  ): Promise<void>
  {
    const requestNumber = ++this.requestNumber;
    const knownIds = [...knownScreenshotIds];
    this.current.set({ phase: CapturePhase.Saving, commandId });
    try {
      const response = await fetch(
        `/api/conversations/${encodeURIComponent(conversationId)}/screenshots`,
        {
          method: 'POST',
          headers: { [viewRequestHeader]: viewRequestMarker, 'idempotency-key': commandId },
          signal: AbortSignal.any([
            this.abort.signal,
            AbortSignal.timeout(captureDeadlineMs),
          ]),
        },
      );
      const answeredAt = new Date().toISOString();
      const fileId = await readCaptureFileId(response);
      if (requestNumber !== this.requestNumber)
        return;
      this.applyReply(commandId, response.status, fileId, answeredAt, knownIds);
    } catch {
      if (requestNumber !== this.requestNumber)
        return;
      this.current.set({ phase: CapturePhase.Unknown, commandId, startedAt: new Date().toISOString() });
    }
  }

  /** Choose the next action from the HTTP status and any saved file id. */
  private applyReply(
    commandId: string,
    status: number,
    fileId: string | undefined,
    answeredAt: string,
    knownIds: string[],
  ): void
  {
    if (status === createdStatus)
    {
      if (fileId !== undefined)
      {
        this.current.set({
          phase: CapturePhase.Saved,
          fileId,
          repeated: knownIds.includes(fileId),
        });
        return;
      }
      this.current.set({ phase: CapturePhase.Unknown, commandId, startedAt: answeredAt });
      return;
    }
    if (status === 422)
    {
      this.current.set({ phase: CapturePhase.Rejected, fileId: fileId ?? noRejectionReference, answeredAt });
      return;
    }
    if (status === 401 || status === 403) {
      this.current.set({ phase: CapturePhase.AccessChanged, answeredAt, signIn: status === 401 });
      return;
    }
    if (status === 503) {
      this.current.set({ phase: CapturePhase.Failed, commandId, answeredAt, sameKeyRetry: true });
      return;
    }
    this.current.set({ phase: CapturePhase.Failed, commandId, answeredAt, sameKeyRetry: false });
  }
}

/** Require a saved receipt on success and keep the HTTP outcome if the body is damaged. */
async function readCaptureFileId(response: Response): Promise<string | undefined>
{
  const schema = response.status === createdStatus ? fileUploadReceiptSchema : rejectedFileSchema;
  try
  {
    const reply = schema.safeParse(await response.json());
    if (reply.success)
      return reply.data.fileId;
    return undefined;
  }
  catch
  {
    return undefined;
  }
}

/** Explain the capture result and the actions safe to offer for that result. */
export function captureView(
  state: CaptureState,
  attachments: ChatAttachment[],
): CaptureViewModel | undefined
{
  if (state.phase === CapturePhase.Idle)
    return undefined;
  if (state.phase === CapturePhase.Saving) {
    return view(CaptureNotice.Applying, 'Capturing and saving screenshot…', '', false, false);
  }
  if (state.phase === CapturePhase.Saved) {
    const attachment = attachments.find(findAttachmentById.bind(undefined, state.fileId));
    const notice = state.repeated ? repeatedCapture : newCapture;
    const result = view(CaptureNotice.Confirmed, notice.message, notice.detail, false, false);
    const evidenceAt = attachment?.screenshot?.capturedAt;
    if (evidenceAt)
      result.evidenceAt = evidenceAt;
    return result;
  }
  if (state.phase === CapturePhase.Rejected) {
    return { ...view(CaptureNotice.Refused, 'Screenshot rejected',
      'The security scan refused this image. Nothing was saved.', false, false),
    timestamp: state.answeredAt };
  }
  if (state.phase === CapturePhase.Failed) {
    const detail = state.sameKeyRetry ? FAILED_SCREENSHOT_DETAIL : newAttempt;
    return { ...view(CapturePhase.Failed, "Screenshot wasn't saved", detail,
      state.sameKeyRetry, false), timestamp: state.answeredAt };
  }
  if (state.phase === CapturePhase.AccessChanged) {
    const detail = state.signIn ? signInAgain : checkFiles;
    return { ...view(CapturePhase.AccessChanged, 'Screenshot access changed', detail, false, false),
      timestamp: state.answeredAt };
  }
  return unknownCaptureView(state);
}

/** Distinguish a lost reply from a failed or completed file list check. */
function unknownCaptureView(
  state: Extract<CaptureState, { phase: typeof CapturePhase.Unknown }>,
): CaptureViewModel
{
  if (state.checkedAt) {
    return view(CapturePhase.Unknown, uncertainCapture,
      checkedUnknownDetail(state.checkedAt, state.commandId), false, true);
  }
  if (state.checkFailedAt) {
    const failedAt = utcDateTime(state.checkFailedAt);
    return view(CapturePhase.Unknown, `Could not read Files at ${failedAt}.`,
      `Check status again when the connection returns. Reference: ${state.commandId}.`,
      false, false);
  }
  return view(CapturePhase.Unknown, uncertainCapture,
    `${UNKNOWN_SCREENSHOT_DETAIL} ${state.commandId}.`, false, false);
}

/** Show when the files were checked and how to repeat without making a copy. */
function checkedUnknownDetail(checkedAt: string, commandId: string): string
{
  const readTime = utcDateTime(checkedAt);
  return `Files read again at ${readTime}. If your screenshot is not there, send the same `
    + `request again. It cannot make a second copy. Reference: ${commandId}.`;
}

/** Find the matching saved screenshot to show when it was captured. */
function findAttachmentById(fileId: string, attachment: ChatAttachment): boolean
{
  return attachment.fileId === fileId;
}

/** Pair the message with the two retry options shown in the workspace. */
function view(
  kind: PresentationState,
  message: string,
  detail: string,
  safeToRetry: boolean,
  repeatAvailable: boolean,
): CaptureViewModel
{
  return { kind, message, detail, safeToRetry, repeatAvailable };
}
