/** @file Draw decorative symbols for chat controls and activity reports. */

import { ChangeDetectionStrategy, Component, input } from '@angular/core';

// Use outlined marks for chat controls, except the filled Agent and Stop marks.
/** Draw a session mark when no recognised symbol is supplied. */
@Component({ selector: 'oc-icon', changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-icon.component.html',
  styleUrl: './chat-icon.component.css',
})
export class ChatIconComponent
{
  /** Choose the symbol displayed next to this control or message. */
  readonly name = input('');
}
