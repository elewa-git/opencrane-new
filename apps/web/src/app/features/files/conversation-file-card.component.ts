import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { DogEar } from '../../elements/paper';
import {
  capturedByLine, fileName, fileType, screenshotCaption,
} from '../../../../state/files/file-presentation';
import type { ScreenshotFacts } from '../../../../state/files/screenshot-capture.types';
import { shortTime } from '../../../../state/presentation';
import { fileUrl } from '../../../../state/files/file-url';

@Component({
  selector: 'oc-conversation-file-card',
  imports: [DogEar],
  templateUrl: './conversation-file-card.component.html',
  styleUrl: './conversation-file-card.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConversationFileCardComponent {
  readonly conversationId = input.required<string>();
  readonly path = input.required<string>();
  readonly createdAt = input.required<string>();
  readonly createdBy = input.required<'you' | 'participant' | 'assistant'>();
  readonly downloadAllowed = input(false);
  readonly scanWarning = input('');
  readonly thumbnailUrl = input('');
  readonly screenshot = input<ScreenshotFacts | undefined>();
  readonly opened = output<string>();
  readonly filesOpened = output<void>();

  protected readonly name = computed(this.displayName.bind(this));
  protected readonly nameId = computed(this.fileNameId.bind(this));
  protected readonly type = computed(this.displayType.bind(this));
  protected readonly downloadUrl = computed(this.fileDownloadUrl.bind(this));
  protected readonly thumbnailFailed = signal(false);
  private readonly attempt = signal(0);
  protected readonly caption = computed(this.screenshotCaption.bind(this));
  protected readonly capturedBy = computed(this.captureLine.bind(this));
  protected readonly thumbnailSource = computed(this.thumbnailPath.bind(this));
  protected readonly previewButtonLabel = computed(this.previewLabel.bind(this));
  protected readonly previewButtonName = computed(this.previewName.bind(this));

  /** Give the preview dialog the full path of the selected file. */
  protected open(): void {
    this.opened.emit(this.path());
  }

  /** Request a new thumbnail URL without changing the file. */
  protected retryThumbnail(): void {
    this.thumbnailFailed.set(false);
    this.attempt.update(value => value + 1);
  }

  /** Retry a broken thumbnail before offering to open the preview. */
  protected previewAction(): void {
    if (this.thumbnailFailed()) {
      this.retryThumbnail();
      return;
    }
    this.open();
  }

  /** Tell the conversation to open its Files tab. */
  protected showFiles(): void {
    this.filesOpened.emit();
  }

  /** Show the time the file was added to this conversation. */
  protected time(): string {
    return shortTime(this.createdAt());
  }

  /** Show the file name without its storage path. */
  private displayName(): string {
    return fileName(this.path());
  }

  /** Use the extension to label the file card. */
  private displayType(): string {
    return fileType(this.path());
  }

  /** Keep the download linked to this conversation and file. */
  private fileDownloadUrl(): string {
    return fileUrl(this.conversationId(), this.path());
  }

  /** Give the accessible name a stable id derived from the full path. */
  private fileNameId(): string {
    const safePath = encodeURIComponent(this.path()).replaceAll('%', '-');
    return `file-name-${safePath}`;
  }

  /** Identify the computer only for a screenshot. */
  private screenshotCaption(): string {
    const facts = this.screenshot();
    return facts ? screenshotCaption(facts.computerId) : '';
  }

  /** Describe the author and time of a screenshot. */
  private captureLine(): string {
    const facts = this.screenshot();
    if (!facts) return '';
    return capturedByLine(this.createdBy(), facts);
  }

  /** Distinguish each retry from the cached thumbnail request. */
  private thumbnailPath(): string {
    const source = this.thumbnailUrl();
    if (!source || this.attempt() === 0) return source;
    return `${source}&attempt=${this.attempt()}`;
  }

  /** Tell the reader whether the button opens or retries the preview. */
  private previewLabel(): string {
    if (this.thumbnailFailed()) return 'Try preview again';
    return 'Open preview';
  }

  /** Include the file name when announcing the preview button. */
  private previewName(): string {
    if (this.thumbnailFailed()) return `Try preview again for ${this.name()}`;
    return `Open preview of ${this.name()}`;
  }
}
