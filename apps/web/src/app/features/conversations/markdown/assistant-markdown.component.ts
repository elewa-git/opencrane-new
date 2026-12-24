import {
  ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, output, signal,
  type OnDestroy,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { DogEar } from '../../../elements/paper';
import { MermaidDiagramComponent } from './mermaid-diagram.component';
import { parseMarkdown, type MarkdownBlock } from './markdown-parser';
import { fileName } from '../../../../../state/files/file-presentation';
import { fileUrl } from '../../../../../state/files/file-url';
import { navigateInApp } from '../../../core/navigate';
import type { BlockFeedback } from '../../../../../state/conversations/reply-display.types';
import { untilAborted } from '../../../../../state/conversations/until-aborted';

@Component({
  selector: 'oc-assistant-markdown',
  imports: [NgTemplateOutlet, DogEar, MermaidDiagramComponent],
  templateUrl: './assistant-markdown.component.html',
  styleUrls: ['./transcript.css', './assistant-markdown.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(focusin)': 'rememberFocus()', '(focusout)': 'forgetFocus()' },
})
export class AssistantMarkdownComponent implements OnDestroy {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly lifetime = new AbortController();
  private returnFocus: HTMLElement | null = null;
  readonly text = input.required<string>();
  readonly conversationId = input('');
  readonly availableFiles = input<string[]>([]);
  readonly volatile = input(false);
  readonly inlineOnly = input(false);
  readonly navigationBlocked = input(false);
  readonly citationOpened = output<string>();
  readonly fileOpened = output<string>();
  readonly sharingAllowed = input(false);
  readonly sharingBlocked = input(false);
  readonly fileShareRequested = output<string>();
  protected readonly blocks = computed(this.parseReply.bind(this));
  protected readonly copyStatus = signal<BlockFeedback | null>(null);

  /** Prepare only the Markdown blocks allowed for this reply. */
  private parseReply(): MarkdownBlock[] {
    return parseMarkdown(this.text(), this.inlineOnly());
  }

  /** Handle plain clicks inside the app and prevent navigation from a blocked reply. */
  protected followAppLink(event: MouseEvent, href: string): void {
    if (this.navigationBlocked()) {
      event.preventDefault();
      return;
    }
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    navigateInApp(href);
  }

  /** Resolve a published artifact only when its decoded name matches one available file. */
  protected publishedFile(link: string | undefined): string {
    if (!link) return '';
    const prefix = link.startsWith('file://') ? 'file:///workspace/artifacts/'
      : '/workspace/artifacts/';
    if (!link.startsWith(prefix)) return '';
    let name: string;
    try {
      name = decodeURIComponent(link.slice(prefix.length));
    } catch {
      return '';
    }
    if (!name || name.includes('/') || name.includes('\\')) return '';
    /** Compare the final file name with the decoded link target. */
    function matchesName(file: string): boolean {
      return fileName(file) === name;
    }
    const matches = this.availableFiles().filter(matchesName);
    return matches.length === 1 ? matches[0] ?? '' : '';
  }

  /** Pass the shared file path to the conversation preview. */
  protected openFile(path: string): void {
    this.fileOpened.emit(path);
  }

  /** Ask the host to share a fresh copy only when sharing is available. */
  protected requestFileShare(link: string): void {
    if (this.sharingAllowed() && !this.sharingBlocked()) {
      this.fileShareRequested.emit(link);
    }
  }

  /** Show a readable file name when the label contains the computer path. */
  protected fileLabel(label: string, path: string): string {
    if (label.includes('/workspace/artifacts/')) return fileName(path);
    return label;
  }

  /** Request the inline version of a shared image for this conversation. */
  protected imageUrl(path: string): string {
    return fileUrl(this.conversationId(), path, true);
  }

  /** Keep the last file name visible when the original file cannot be opened. */
  protected unsharedFileName(link: string | undefined): string {
    if (!link) return 'File';
    const withoutSuffix = link.split(/[?#]/u, 1)[0] ?? '';
    let decoded = withoutSuffix;
    try {
      decoded = decodeURIComponent(withoutSuffix);
    } catch {
      // Keep malformed names as text so the reply still explains the missing file.
    }
    // Show only the last name, including when the path has encoded separators.
    const normalised = decoded.replaceAll('\\', '/');
    return fileName(normalised) || 'File';
  }

  /** Ignore pending copies and return focus when the reply disappears. */
  ngOnDestroy(): void {
    this.lifetime.abort();
    this.copyStatus.set(null);
    this.returnFocus?.focus();
    this.returnFocus = null;
  }

  /** Remember the transcript if a private reply holding focus can disappear. */
  protected rememberFocus(): void {
    if (!this.volatile()) return;
    // Remember the parent before Angular detaches the focused control.
    const element = this.element.nativeElement;
    this.returnFocus = element.closest<HTMLElement>('.transcript');
  }

  /** Let removal of a private reply restore focus before handling blur. */
  protected forgetFocus(): void {
    // Let destruction restore focus before a removal-triggered blur clears the parent.
    queueMicrotask(this.checkFocus.bind(this));
  }

  /** Forget the transcript once focus has moved to another control. */
  private checkFocus(): void {
    if (!this.element.nativeElement.contains(document.activeElement)) {
      this.returnFocus = null;
    }
  }

  /** Report clipboard success or failure only while the reply remains visible. */
  protected async copyCode(block: MarkdownBlock, blockIndex: number): Promise<void> {
    try {
      const copying = navigator.clipboard.writeText(block.text);
      await untilAborted(copying, this.lifetime.signal);
      if (this.lifetime.signal.aborted) {
        return;
      }
      this.copyStatus.set({ blockIndex, code: block.text, text: 'Copied' });
    } catch {
      if (this.lifetime.signal.aborted) {
        return;
      }
      this.copyStatus.set({ blockIndex, code: block.text, text: 'Could not copy. Try again.' });
    }
  }
}
