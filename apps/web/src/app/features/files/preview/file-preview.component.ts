/** @file Choose the file viewer and release preview data when the dialog closes. */

// File-view interaction follows Open Terminal; commit b58442aa8599755525878f917b621e0145b0e8f7 (MIT).
// See docs/design/chat/OPEN-TERMINAL-LICENSE.txt for its preview fallback and workspace root.
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';
import { SharedStateComponent } from '../../../elements/status/shared-state.component';
import {
  ChangeDetectionStrategy, Component, afterNextRender, computed, inject, input, output,
  type OnDestroy,
} from '@angular/core';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import {
  capturedByLine, fileName, fileSize, imageSize, screenshotCaption,
} from '../../../../../state/files/file-presentation';
import { FileCreator, type ScreenshotCreator, type ScreenshotFacts } from '../../../../../state/files/screenshots/screenshot-capture.types';
import { fileUrl } from '../../../../../state/files/file-url';

import { FilePreviewStore } from '../../../../../state/files/preview/file-preview.store';
import {
  PreviewAction, PreviewKind, PreviewStatus,
} from '../../../../../state/files/preview/file-preview.types';

/** Show a checked preview and ask the workspace for a fresh access check when needed. */
@Component({
  selector: 'oc-file-preview',
  imports: [SharedStateComponent, OverlayPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './file-preview.component.html',
  styleUrl: './file-preview.component.css',
})
export class FilePreviewComponent implements OnDestroy
{
  /** Identify the exact saved file, including its directory. */
  readonly path = input.required<string>();
  /** Ask for the attachment from the current conversation only. */
  readonly conversationId = input.required<string>();
  /** Describe the original computer and dimensions for a screenshot. */
  readonly screenshot = input<ScreenshotFacts | undefined>();
  /** Identify the person who captured the screenshot. */
  readonly createdBy = input<ScreenshotCreator>(FileCreator.You);
  /** Name the conversation the user will return to on close. */
  readonly conversationTitle = input('');
  /** Show the original file link only when the workspace offers downloads. */
  readonly downloadAllowed = input(true);
  /** Ask the workspace to close the dialog and return focus. */
  readonly closed = output<void>();
  /** Ask the workspace to check access again before retrying a refused preview. */
  readonly accessCheckRequested = output<void>();
  protected readonly originalUrl = computed(this.originalFileUrl.bind(this));
  protected readonly filename = computed(this.displayFileName.bind(this));
  protected readonly store = new FilePreviewStore();
  protected readonly actions = PreviewAction;
  protected readonly kinds = PreviewKind;
  protected readonly statuses = PreviewStatus;
  protected readonly safeUrl = computed(this.pdfUrl.bind(this));
  protected readonly screenshotDescription = computed(this.screenshotLine.bind(this));
  protected readonly description = computed(this.sheetDescription.bind(this));
  protected readonly imageAlt = computed(this.previewImageAlt.bind(this));
  private readonly sanitizer = inject(DomSanitizer);

  /** Wait for the preview sheet to render before starting the download. */
  constructor()
  {
    afterNextRender(this.startLoading.bind(this));
  }

  /** Cancel the download and release the browser’s copy of the file. */
  ngOnDestroy(): void
  {
    this.store.close();
  }

  /** Ask the store to replace the previous read with this file. */
  protected reload(): Promise<void>
  {
    return this.store.load(this.conversationId(), this.path());
  }

  /** Tell the workspace to check access before trying the file again. */
  protected async checkAccessAndReload(): Promise<void>
  {
    this.accessCheckRequested.emit();
    await this.reload();
  }

  /** Show the size of the captured screen in pixels. */
  protected dimensions(facts: ScreenshotFacts): string
  {
    return imageSize(facts.width, facts.height);
  }

  /** Show the file size beside the screenshot. */
  protected size(facts: ScreenshotFacts): string
  {
    return fileSize(facts.size);
  }

  /** Start the first read once the sheet is visible. */
  private startLoading(): void
  {
    void this.reload();
  }

  /** Trust only a local PDF created from this dialog's checked response. */
  private pdfUrl(): SafeResourceUrl | undefined
  {
    const url = this.store.url();
    if (this.store.kind() !== PreviewKind.Pdf || !url?.startsWith('blob:'))
      return undefined;
    const address = url + '#toolbar=0&navpanes=0&view=FitH';
    return this.sanitizer.bypassSecurityTrustResourceUrl(address);
  }

  /** Keep downloads scoped to this conversation and file path. */
  private originalFileUrl(): string
  {
    return fileUrl(this.conversationId(), this.path());
  }

  /** Show the name without its containing folders. */
  private displayFileName(): string
  {
    return fileName(this.path());
  }

  /** Identify who captured the screenshot when that information is available. */
  private screenshotLine(): string
  {
    const facts = this.screenshot();
    if (!facts)
      return 'File preview';
    return capturedByLine(this.createdBy(), facts, false);
  }

  /** Give the preview sheet a description for screen readers. */
  private sheetDescription(): string
  {
    return this.screenshot() ? this.screenshotDescription() : 'File preview';
  }

  /** Name a screenshot by its computer and other images by their filename. */
  private previewImageAlt(): string
  {
    const facts = this.screenshot();
    return facts ? screenshotCaption(facts.computerId) : this.filename();
  }
}
