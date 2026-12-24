import {
  ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, output,
  type OnDestroy,
} from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { DogEar } from '../../../elements/paper';
import { MermaidDiagramComponent } from './diagrams/mermaid-diagram.component';
import { parseMarkdown } from './parsing/markdown-parser';
import {
  BlockKind, InlineKind, mermaidLanguage, type MarkdownBlock,
} from './parsing/markdown.types';
import { fileName } from '../../../../../state/files/file-presentation';
import { fileUrl } from '../../../../../state/files/file-url';
import { navigateInApp } from '../../../core/navigate';
import { writeClipboardText } from '../../../core/clipboard';
import { ReplyFocusStore } from '../../../../../state/conversations/markdown/reply-focus.store';
import { ReplyClipboard } from '../../../../../state/conversations/markdown/reply-clipboard.store';

@Component({
  selector: 'oc-assistant-markdown',
  imports: [NgTemplateOutlet, DogEar, MermaidDiagramComponent],
  templateUrl: './assistant-markdown.component.html',
  styleUrls: ['./transcript.css', './assistant-markdown.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(focusin)': 'focus.remember(volatile())', '(focusout)': 'focus.forget()' },
})
export class AssistantMarkdownComponent implements OnDestroy
{
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  protected readonly clipboard = new ReplyClipboard(writeClipboardText);
  protected readonly focus = new ReplyFocusStore(this.element.nativeElement);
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
  protected readonly blockKinds = BlockKind;
  protected readonly inlineKinds = InlineKind;
  protected readonly diagramLanguage = mermaidLanguage;
  protected readonly blocks = computed(this.parseReply.bind(this));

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
  ngOnDestroy(): void
  {
    this.clipboard.destroy();
    this.focus.restore();
  }
}
