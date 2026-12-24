/** @file Keep the folding paper animation separate from the status message. */

import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Use one decorative loading mark across conversation screens. */
@Component({
  selector: 'oc-fold-loader',
  template: `<span class="paper"><i class="centre"></i><span class="edge"><i class="wing"></i></span><span class="edge"><i class="wing"></i></span><span class="edge"><i class="wing"></i></span></span>`,
  styleUrl: './fold-loader.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true' },
})
export class FoldLoaderComponent
{}
