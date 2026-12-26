/** @file Reserve space while the website waits for a list or label. */

import { ChangeDetectionStrategy, Component, input } from '@angular/core';

/** Show a placeholder without announcing a misleading value. */
@Component({
  selector: 'oc-grain-loader',
  template: '',
  styles: `
    :host {
      display: block;
      flex-shrink: 0;
      max-width: 100%;
      border-radius: 5px;
      background: linear-gradient(90deg, #e9edee 0%, #f6f8f8 40%, #e9edee 80%);
      background-size: 200% 100%;
      animation: oc-grain 1.4s linear infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      :host { animation: none; background: #e9edee; }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[style.width]': 'width()', '[style.height]': 'height()' },
})
export class GrainLoaderComponent
{
  /** Set the width of the expected content before it arrives. */
  readonly width = input('100%');
  /** Keep the page from shifting when the content appears. */
  readonly height = input('10px');
}
