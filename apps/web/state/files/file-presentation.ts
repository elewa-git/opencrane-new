/** @file Describe conversation files and screenshots using their saved evidence. */

import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import { fileUploadReceiptSchema } from '@opencrane/protocol-record-receipts';

import type { ChatAttachment } from './records/attachment.types.ts';
import { TurnAuthor, type Turn } from '../conversations/turns/chat-state.types';
import { utcDateTime } from '../presentation';
import { fileUrl } from './file-url';
import { FileCreator, type ScreenshotFacts } from './screenshots/screenshot-capture.types';

const fallbackFileLabel = 'FILE';
const missingScreenshotPath = '';

const maximumExtensionLength = 5;
const bytesPerKilobyte = 1024;
const bytesPerMegabyte = bytesPerKilobyte * bytesPerKilobyte;

/** Match an older virus list against the original warning on this upload. */
export const outdatedScanWarning = fileUploadReceiptSchema.shape.scanWarning.unwrap().value;

/** Show the final name without the storage path. */
export function fileName(path: string): string
{
  const parts = path.split('/');
  return parts.at(-1) ?? path;
}

/** Use a short extension label when displaying a file. */
export function fileType(path: string): string
{
  const name = fileName(path);
  const parts = name.split('.');
  const extension = parts.at(-1) ?? fallbackFileLabel;
  const label = extension.toUpperCase();
  return label.slice(0, maximumExtensionLength);
}

/** Describe the file author relative to the current reader. */
export function fileCreator(author: TurnAuthor): FileCreator
{
  if (author === TurnAuthor.Assistant)
    return FileCreator.Assistant;
  if (author === TurnAuthor.Participant)
    return FileCreator.Participant;
  return FileCreator.You;
}

/** Match the complete path, including the file id, as two uploads may share a name. */
export function attachmentForPath(path: string, attachments: ChatAttachment[])
{
  for (const file of attachments) {
    if (file.path === path)
      return file;
  }
  return undefined;
}

/** Describe the check at upload time, as the virus list may have changed since. */
export function savedScanWarning(file: ChatAttachment | undefined): string
{
  if (file?.scanWarning === outdatedScanWarning)
    return 'Scanned with an outdated virus list.';
  return '';
}

/** Recognise image names supported by the thumbnail view. */
function inlineImage(path: string): boolean
{
  return /\.(?:png|jpe?g|gif|webp|svg)$/iu.test(fileName(path));
}

/** Omit the thumbnail link when the file cannot be read or shown inline. */
export function imageThumbnailUrl(conversationId: string, path: string, mayRead: boolean): string
{
  if (!mayRead || !inlineImage(path))
    return '';
  return fileUrl(conversationId, path, true);
}

/** Show the file size in kilobytes or megabytes. */
export function fileSize(bytes: number): string
{
  if (bytes < bytesPerMegabyte)
    return `${Math.round(bytes / bytesPerKilobyte)} KB`;
  return `${(bytes / bytesPerMegabyte).toFixed(1)} MB`;
}

/** Keep the image width and height in the same order on every screen. */
export function imageSize(width: number, height: number): string
{
  return `${width} × ${height}`;
}

/** Identify the computer without describing the contents of its screen. */
export function screenshotCaption(computerId: string): string
{
  return `Screenshot of ${computerId}. No description of its contents is generated.`;
}

/** Reserve the time and image dimensions for the person who took the screenshot. */
export function capturedByLine(
  createdBy: FileCreator,
  facts: ScreenshotFacts,
  includeImageSize = true,
): string
{
  if (createdBy !== FileCreator.You)
    return 'Captured by another participant';
  const capturedAt = utcDateTime(facts.capturedAt);
  if (!includeImageSize)
    return `Captured by you · ${capturedAt}`;
  return `Captured by you · ${capturedAt} · ${imageSize(facts.width, facts.height)}`;
}

/** Offer a file only when it belongs to a session created by this member. */
export function isOwnedAgentFile(
  path: string, files: string[], selectedId: string,
  conversations: ChatConversation[], memberId: string,
): boolean
{
  if (!files.includes(path))
    return false;
  for (const conversation of conversations) {
    if (conversation.conversationId === selectedId) {
      return conversation.createdBy === memberId;
    }
  }
  return false;
}

/** Identify the screenshot by its saved file id. */
export function screenshotIdFromFile(file: ChatAttachment): string
{
  return file.fileId;
}

/** Find the attachment that matches the saved capture. */
function screenshotWithId(fileId: string, file: ChatAttachment): boolean
{
  return file.fileId === fileId;
}

/** Confirm that the saved screenshot path appears in the transcript. */
export function hasTranscriptScreenshot(
  fileId: string,
  screenshots: ChatAttachment[],
  turns: Turn[],
): boolean
{
  const matches = screenshotWithId.bind(undefined, fileId);
  const screenshot = screenshots.find(matches);
  const screenshotPath = screenshot?.path ?? missingScreenshotPath;
  for (const turn of turns) {
    if (turn.files.includes(screenshotPath))
      return true;
  }
  return false;
}

/** Distinguish saved screenshots from ordinary attachments. */
export function isScreenshotAttachment(file: ChatAttachment): boolean
{
  return Boolean(file.screenshot);
}

/** Include capture details only for a saved screenshot. */
export function screenshotFacts(file: ChatAttachment | undefined): ScreenshotFacts | undefined
{
  if (!file?.screenshot)
    return undefined;
  return { ...file.screenshot, size: file.size };
}

/** Check whether the turn includes one of the saved screenshot paths. */
export function hasScreenshotFile(files: string[], screenshots: ChatAttachment[]): boolean
{
  for (const path of files) {
    for (const screenshot of screenshots) {
      if (screenshot.path === path)
        return true;
    }
  }
  return false;
}
