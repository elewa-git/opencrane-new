import { Component } from '@angular/core';
import { bootstrapApplication } from '@angular/platform-browser';
import { _WatchStartup } from '../../src/bootstrap/startup-error';
import { OverlayPanelComponent } from '../../src/app/elements/dialogs/overlay-panel.component';

// Standalone shared-panel captures qualify the desktop frames that chat opens only on phones.
@Component({
  selector: 'app-root',
  imports: [OverlayPanelComponent],
  template: `<main><h1>Shared overlay visual fixture</h1></main>
    @if (drawer) {
      <oc-hinge-drawer [open]="true" title="Remove access" backLabel="Cancel">
        <p>Review the people who will lose access before confirming.</p>
        <button overlayFooter type="button">Remove access</button>
      </oc-hinge-drawer>
    } @else {
      <oc-modal-sheet [open]="true" title="Review before publishing" backLabel="Cancel">
        <p>Review the people and tools before publishing.</p>
        <button overlayFooter type="button">Publish</button>
      </oc-modal-sheet>
    }`,
})
class OverlayVisualHost
{
  protected readonly drawer = location.search === '?drawer';
}

const startup = bootstrapApplication(OverlayVisualHost);
void _WatchStartup(startup);
