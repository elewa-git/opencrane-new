/** @file Offer a preview and a checked download on a conversation attachment. */

import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { DogEar } from '../../../elements/appearance/paper';
import {
  capturedByLine, fileName, fileType, screenshotCaption,
} from '../../../../../state/files/file-presentation';
import {
  FileCreator, type ScreenshotFacts,
} from '../../../../../state/files/screenshots/screenshot-capture.types';
import { ThumbnailStore } from '../../../../../state/files/preview/thumbnail.store';
import { shortTime } from '../../../../../state/presentation';
import { fileUrl } from '../../../../../state/files/file-url';

/** Display one attachment and let the workspace decide which file to open. */
@Component({
  selector: 'oc-conversation-file-card',
  imports: [DogEar],
  templateUrl: './conversation-file-card.component.html',
  styleUrl: './conversation-file-card.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConversationFileCardComponent
{
  /** Use the conversation that owns the file when building a download link. */
  readonly conversationId = input.required<string>();
  /** Identify the file by its full saved path, even when two files have the same name. */
  readonly path = input.required<string>();
  /** Show when the attachment was added to the conversation. */
  readonly createdAt = input.required<string>();
  /** Name the person or assistant who supplied the file. */
  readonly createdBy = input.required<FileCreator>();
  /** Show the download link only when the workspace offers this action. */
  readonly downloadAllowed = input(false);
  /** Show the warning saved for this particular upload. */
  readonly scanWarning = input('');
  /** Supply the protected preview address when the file has a thumbnail. */
  readonly thumbnailUrl = input('');
  /** Supply capture details only for a screenshot from a computer. */
  readonly screenshot = input<ScreenshotFacts | undefined>();
  /** Request a preview of this file after a successful thumbnail or a retry. */
  readonly opened = output<string>();
  /** Ask the workspace to show the Files panel. */
  readonly filesOpened = output<void>();

  /** Mark only attachments attributed to the assistant. */
  protected readonly creators = FileCreator;
  protected readonly name = computed(this.displayName.bind(this));
  protected readonly nameId = computed(this.fileNameId.bind(this));
  protected readonly type = computed(this.displayType.bind(this));
  protected readonly downloadUrl = computed(this.fileDownloadUrl.bind(this));
  protected readonly thumbnail = new ThumbnailStore(this.thumbnailUrl);
  protected readonly caption = computed(this.screenshotCaption.bind(this));
  protected readonly capturedBy = computed(this.captureLine.bind(this));
  protected readonly previewButtonLabel = computed(this.previewLabel.bind(this));
  protected readonly previewButtonName = computed(this.previewName.bind(this));

  /** Give the preview dialog the full path of the selected file. */
  protected open(): void
  {
    this.opened.emit(this.path());
  }

  /** Retry a broken thumbnail before offering to open the preview. */
  protected previewAction(): void
  {
    if (this.thumbnail.failed())
    {
      this.thumbnail.retry();
      return;
    }
    this.open();
  }

  /** Tell the conversation to open its Files tab. */
  protected showFiles(): void
  {
    this.filesOpened.emit();
  }

  /** Show the time the file was added to this conversation. */
  protected time(): string
  {
    return shortTime(this.createdAt());
  }

  /** Show the file name without its storage path. */
  private displayName(): string
  {
    return fileName(this.path());
  }

  /** Use the extension to label the file card. */
  private displayType(): string
  {
    return fileType(this.path());
  }

  /** Keep the download linked to this conversation and file. */
  private fileDownloadUrl(): string
  {
    return fileUrl(this.conversationId(), this.path());
  }

  /** Give the accessible name a stable id derived from the full path. */
  private fileNameId(): string
  {
    const encoded = encodeURIComponent(this.path());
    const safePath = encoded.replaceAll('%', '-');
    return `file-name-${safePath}`;
  }

  /** Identify the computer only for a screenshot. */
  private screenshotCaption(): string
  {
    const facts = this.screenshot();
    if (facts)
      return screenshotCaption(facts.computerId);
    return '';
  }

  /** Describe the author and time of a screenshot. */
  private captureLine(): string
  {
    const facts = this.screenshot();
    if (!facts)
      return '';
    return capturedByLine(this.createdBy(), facts);
  }

  /** Tell the reader whether the button opens or retries the preview. */
  private previewLabel(): string
  {
    if (this.thumbnail.failed())
      return 'Try preview again';
    return 'Open preview';
  }

  /** Include the file name when announcing the preview button. */
  private previewName(): string
  {
    if (this.thumbnail.failed())
      return `Try preview again for ${this.name()}`;
    return `Open preview of ${this.name()}`;
  }
}
