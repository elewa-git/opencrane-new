/** @file Keep keyboard navigation inside the open menu on a small screen. */

import {
  ChangeDetectionStrategy, Component, ElementRef, inject, input, output,
} from '@angular/core';
import { Overlay } from '../overlay/overlay';

/** Match browser key names to the directions offered by this menu. */
const MenuKey = {
  Down: 'ArrowDown',
  Right: 'ArrowRight',
  Up: 'ArrowUp',
  Left: 'ArrowLeft',
  First: 'Home',
  Last: 'End',
} as const;

/** Show the page links in a modal menu and let the host handle navigation. */
@Component({
  selector: 'oc-navigation-menu',
  imports: [Overlay],
  templateUrl: './navigation-menu.component.html',
  styleUrl: './navigation-menu.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NavigationMenuComponent
{
  /** Show the panel while its page asks for it. */
  readonly open = input(false);
  /** Give the menu an accessible name. */
  readonly label = input.required<string>();
  /** Return keyboard focus here when the panel closes, if the control is still visible. */
  readonly returnFocusTo = input<HTMLElement>();
  /** Tell the host to clear its open state after dismissal. */
  readonly closed = output<void>();
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Keep arrow navigation in the menu when a control opens its own dialog. */
  protected move(event: KeyboardEvent): void
  {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement))
      return;
    const dialog = active.closest('dialog');
    const controls = this.element.nativeElement.querySelectorAll<HTMLElement>('nav button, nav a');
    const links: HTMLElement[] = [];
    for (const control of controls) {
      if (control.closest('dialog') === dialog)
        links.push(control);
    }
    const current = links.indexOf(active);
    let next: number;
    switch (event.key) {
      case MenuKey.Down:
      case MenuKey.Right:
        next = (current + 1) % links.length;
        break;
      case MenuKey.Up:
      case MenuKey.Left:
        next = (current - 1 + links.length) % links.length;
        break;
      case MenuKey.First:
        next = 0;
        break;
      case MenuKey.Last:
        next = links.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    links[next]?.focus();
  }
}
