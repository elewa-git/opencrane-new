/** @file Offer the source of a diagram until the browser finishes drawing it. */

import {
  ChangeDetectionStrategy, Component, inject, InjectionToken, input,
  type OnDestroy,
} from '@angular/core';
import { writeClipboardText } from '../../../../core/clipboard';
import { ReplyClipboard } from '../../../../../../state/conversations/markdown/reply-clipboard.store';
import { DiagramStore } from '../../../../../../state/conversations/markdown/diagram.store';
import type { RenderMermaid } from '../../../../../../state/conversations/markdown/reply-display.types';
import { untilAborted } from '../../../../../../state/conversations/markdown/cancellation/until-aborted';

/** Load the renderer on demand and stop waiting when the reply disappears. */
async function loadAndRender(code: string, signal?: AbortSignal): Promise<{ svg: string }> {
  const loading = import('./mermaid-renderer');
  const { renderMermaid } = await untilAborted(loading, signal);
  signal?.throwIfAborted();
  return renderMermaid(code, signal);
}

/** Supply the lazy diagram renderer through Angular injection. */
function rendererFactory(): RenderMermaid {
  return loadAndRender;
}

const rendererOptions = { providedIn: 'root' as const, factory: rendererFactory };
/** Load the browser renderer only after a complete diagram has arrived. */
export const MERMAID_RENDERER = new InjectionToken<RenderMermaid>('Mermaid renderer', rendererOptions);

/** Display a rendered diagram or keep the original text available to copy. */
@Component({
  selector: 'oc-mermaid-diagram',
  template: `
    @if (diagram.imageUrl()) {
      <figure><img [src]="diagram.imageUrl()" alt="Diagram" /></figure>
    } @else {
      <section class="code-block" aria-label="Diagram source">
        <div class="code-heading"><span>Mermaid</span>
          <button type="button" (click)="clipboard.copy(code())">Copy code</button>
        </div>
        <pre><code>{{ code() }}</code></pre>
        @if (clipboard.result(); as outcome) {
          <span role="status">{{ outcome.text }}</span>
        }
      </section>
    }
  `,
  styles: [`
    :host { display: block; min-width: 0; }
    figure, .code-block { margin: 0 0 12px; }
    figure { max-width: 100%; overflow-x: auto; }
    img { display: block; max-width: 100%; height: auto; }
    .code-block { border: 1px solid #dee3e4; border-radius: 9px; overflow: hidden; }
    .code-heading { display: flex; align-items: center; justify-content: space-between;
      background: #eef1f2; padding: 0 12px; font: 11px var(--oc-font-mono); }
    .code-heading button { min-height: 44px; padding: 8px; flex-shrink: 0;
      color: var(--oc-accent-dark); }
    pre { overflow-x: auto; margin: 0; padding: 12px; background: #fbfcfc; }
    code { font: 12px var(--oc-font-mono); }
    [role=status] { display: block; padding: 4px 12px; font-size: 12px; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MermaidDiagramComponent implements OnDestroy
{
  protected readonly clipboard = new ReplyClipboard(writeClipboardText);
  /** Supply the original drawing instructions from the reply. */
  readonly code = input.required<string>();
  /** Wait for the closing code fence before asking for a drawing. */
  readonly closed = input.required<boolean>();
  /** Stop work if a private reply disappears during a render. */
  readonly volatile = input(false);
  protected readonly diagram = new DiagramStore(
    this.code, this.closed, this.volatile, inject(MERMAID_RENDERER), this.clipboard,
  );

  /** Stop waiting for outstanding copies when the component is destroyed. */
  ngOnDestroy(): void
  {
    this.clipboard.destroy();
  }
}
