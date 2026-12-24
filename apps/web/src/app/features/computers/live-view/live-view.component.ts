import { ModalSheetComponent } from '../../../elements/dialogs/modal-sheet.component';
import { SharedStateComponent, type PresentationState } from '../../../elements/status/shared-state.component';
import { CaptureStatusComponent } from '../capture-status.component';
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
import { sharedStateKindSchema } from '@opencrane/protocol';
import { LiveViewStore } from '../../../../../state/computers/live-view/live-view.store';
import {
  ViewerState,
  type ViewerConstructor,
  type ViewerLoader,
} from '../../../../../state/computers/live-view/live-view.types';
import type { CaptureViewModel } from '../../../../../state/files/screenshots/screenshot-capture.types';

const captureState = sharedStateKindSchema.enum;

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
export const LIVE_VIEWER = new InjectionToken<ViewerLoader>(
  'live viewer', viewerProvider,
);

@Component({
  selector: 'oc-live-view',
  imports: [SharedStateComponent, CaptureStatusComponent, ModalSheetComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './live-view.component.html',
  styleUrl: './live-view.component.css',
})
export class LiveViewComponent implements OnDestroy, OnChanges
{
  readonly conversationId = input.required<string>();
  readonly capture = input<CaptureViewModel | undefined>();
  readonly captureBusy = input(false);
  readonly captureChecking = input(false);
  readonly captureCanStart = input(true);
  readonly captureRequested = output<void>();
  readonly captureRepeated = output<void>();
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
    const state = this.store.state();
    if (state === ViewerState.Connecting)
      return 'checking';
    if (state === ViewerState.Viewing)
      return 'ready';
    if (state === ViewerState.Failed)
      return 'failed';
    if (state === ViewerState.Unavailable)
      return 'refused';
    if (state === ViewerState.AccessChanged) {
      return 'access_changed';
    }
    return 'paused';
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
    if (this.capture()?.kind === captureState.unknown) {
      this.captureStatusChecked.emit();
      return;
    }
    if (this.capture()?.kind === captureState.failed && this.capture()?.safeToRetry) {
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
