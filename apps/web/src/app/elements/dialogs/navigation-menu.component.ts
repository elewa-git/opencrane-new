import {
  ChangeDetectionStrategy, Component, ElementRef, inject, input, output,
} from '@angular/core';
import { Overlay } from './overlay';

@Component({
  selector: 'oc-navigation-menu',
  imports: [Overlay],
  templateUrl: './navigation-menu.component.html',
  styleUrls: ['./overlay.css', './navigation-menu.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NavigationMenuComponent {
  readonly open = input(false);
  readonly label = input.required<string>();
  readonly returnFocusTo = input<HTMLElement>();
  readonly closed = output<void>();
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);

  /** Keep arrow navigation in the menu when a control opens its own dialog. */
  protected move(event: KeyboardEvent): void {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement)) return;
    const dialog = active.closest('dialog');
    const controls = this.element.nativeElement.querySelectorAll<HTMLElement>('nav button, nav a');
    const links: HTMLElement[] = [];
    for (const control of controls) {
      if (control.closest('dialog') === dialog) links.push(control);
    }
    const current = links.indexOf(active);
    let next: number;
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        next = (current + 1) % links.length;
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        next = (current - 1 + links.length) % links.length;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = links.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    links[next]?.focus();
  }
}
