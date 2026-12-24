import {
  ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, output, signal,
  type OnDestroy,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { DogEar } from '../elements/paper';
import { MermaidDiagram } from './mermaid-diagram';
import { parseMarkdown, type MarkdownBlock } from './markdown-parser';
import { fileName } from './file-presentation';
import { fileUrl } from '../../../state/files/file-url';
import { navigateInApp } from '../core/navigate';
import { untilAborted } from './until-aborted';

@Component({
  selector: 'oc-assistant-markdown',
  imports: [NgTemplateOutlet, DogEar, MermaidDiagram],
  templateUrl: './assistant-markdown.html',
  styleUrls: ['./transcript.css', './assistant-markdown.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(focusin)': 'rememberFocus()', '(focusout)': 'forgetFocus()' },
})
export class AssistantMarkdown implements OnDestroy {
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
  protected readonly copyStatus = signal<{
    blockIndex: number;
    code: string;
    text: string;
  } | null>(null);

  private parseReply(): MarkdownBlock[] {
    return parseMarkdown(this.text(), this.inlineOnly());
  }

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
    function matchesName(file: string): boolean {
      return fileName(file) === name;
    }
    const matches = this.availableFiles().filter(matchesName);
    return matches.length === 1 ? matches[0] ?? '' : '';
  }

  protected openFile(path: string): void {
    this.fileOpened.emit(path);
  }

  protected requestFileShare(link: string): void {
    if (this.sharingAllowed() && !this.sharingBlocked()) {
      this.fileShareRequested.emit(link);
    }
  }

  protected fileLabel(label: string, path: string): string {
    if (label.includes('/workspace/artifacts/')) return fileName(path);
    return label;
  }

  protected imageUrl(path: string): string {
    return fileUrl(this.conversationId(), path, true);
  }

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

  ngOnDestroy(): void {
    this.lifetime.abort();
    this.copyStatus.set(null);
    this.returnFocus?.focus();
    this.returnFocus = null;
  }

  protected rememberFocus(): void {
    if (!this.volatile()) return;
    // Remember the parent before Angular detaches the focused control.
    const element = this.element.nativeElement;
    this.returnFocus = element.closest<HTMLElement>('.transcript');
  }

  protected forgetFocus(): void {
    // Let destruction restore focus before a removal-triggered blur clears the parent.
    queueMicrotask(this.checkFocus.bind(this));
  }

  private checkFocus(): void {
    if (!this.element.nativeElement.contains(document.activeElement)) {
      this.returnFocus = null;
    }
  }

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
