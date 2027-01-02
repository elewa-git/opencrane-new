/** @file Display an authorised desktop and pass screenshot actions to the chat workspace. */

import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  inject,
  InjectionToken,
  input,
  output,
  viewChild,
  type OnDestroy,
  type OnChanges,
  type SimpleChanges,
} from '@angular/core';
import { OverlayPanelComponent } from '../../../elements/dialogs/overlay-panel.component';
import {
  SharedStateComponent,
} from '../../../elements/status/shared-state.component';
import type { PresentationState } from '../../../core/presentation.types';
import { CaptureStatusComponent } from '../capture-status.component';
import { LiveViewStore } from '../../../../../state/computers/live-view/live-view.store';
import {
  ViewerNotice,
  ViewerState,
  type ViewerConstructor,
  type ViewerLoader,
} from '../../../../../state/computers/live-view/live-view.types';
import {
  CapturePhase, type CaptureViewModel,
} from '../../../../../state/files/screenshots/screenshot-capture.types';

/** Load noVNC only when someone has permission to watch the desktop. */
async function loadViewer(): Promise<ViewerConstructor>
{
  const viewer = await import('./viewer/novnc-constructor');
  return viewer.default;
}

/** Allow browser tests to supply a viewer without a real desktop. */
function viewerFactory()
{
  return loadViewer;
}
const viewerProvider = { factory: viewerFactory };
/** Supply the desktop viewer when the store has permission to attach it. */
export const LIVE_VIEWER = new InjectionToken<ViewerLoader>(
  'live viewer', viewerProvider,
);

/** Open a read-only desktop and return capture actions to the conversation. */
@Component({
  selector: 'oc-live-view',
  imports: [SharedStateComponent, CaptureStatusComponent, OverlayPanelComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './live-view.component.html',
  styleUrl: './live-view.component.css',
})
export class LiveViewComponent implements OnDestroy, OnChanges
{
  /** Ask for the desktop associated with this conversation. */
  readonly conversationId = input.required<string>();
  /** Show the latest screenshot result for the selected conversation. */
  readonly capture = input<CaptureViewModel | undefined>();
  /** Block concurrent screenshot actions while a request is in progress. */
  readonly captureBusy = input(false);
  /** Show that the workspace is checking an uncertain save. */
  readonly captureChecking = input(false);
  /** Offer a new request only when the previous one permits it. */
  readonly captureCanStart = input(true);
  /** Ask the workspace to take a new screenshot. */
  readonly captureRequested = output<void>();
  /** Ask the workspace to reuse the original request reference. */
  readonly captureRepeated = output<void>();
  /** Ask the workspace to check Files before repeating an uncertain request. */
  readonly captureStatusChecked = output<void>();
  private readonly display = viewChild.required<ElementRef<HTMLElement>>('display');
  protected readonly ViewerState = ViewerState;
  protected readonly store = new LiveViewStore(
    this.conversationId,
    this.displayHost.bind(this),
    inject(LIVE_VIEWER),
  );

  /** Give noVNC the container for this dialog's canvas. */
  private displayHost(): HTMLElement
  {
    return this.display().nativeElement;
  }

  /** Tell the viewer whether access has already been checked. */
  protected connectionDetail()
  {
    if (this.store.accessConfirmed())
      return 'Access confirmed. Starting the desktop…';
    return 'Checking your access…';
  }

  /** Choose the shared status message for the current connection. */
  protected viewState(): PresentationState
  {
    return ViewerNotice[this.store.state()];
  }

  /** Keep a previous conversation's desktop out of the next conversation. */
  ngOnChanges(changes: SimpleChanges): void
  {
    if (changes['conversationId'] && !changes['conversationId'].firstChange) {
      this.store.panelClosed();
    }
  }

  /** Disconnect the viewer when its conversation leaves the screen. */
  ngOnDestroy(): void
  {
    this.store.panelClosed();
  }

  /** Prevent two screenshot requests while the first is pending. */
  protected requestCapture(): void
  {
    if (this.captureBusy() || !this.captureCanStart())
      return;
    this.captureRequested.emit();
  }

  /** Check a missing reply before offering a safe repeat. */
  protected captureAction(): void
  {
    if (this.captureBusy())
      return;
    const capture = this.capture();
    if (capture?.kind === CapturePhase.Unknown) {
      this.captureStatusChecked.emit();
      return;
    }
    if (capture?.kind === CapturePhase.Failed && capture.safeToRetry) {
      this.captureRepeated.emit();
    }
  }

  /** Keep a repeat tied to the existing screenshot request. */
  protected repeatCapture(): void
  {
    if (this.captureBusy())
      return;
    this.captureRepeated.emit();
  }
}
