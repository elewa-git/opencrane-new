/** @file Match app names in tool lists to locally bundled logos. */

import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { appLogo } from '../../../../../state/tools/register/featured-apps';

/** Show the same logo for a tool in the register and its shortcut. */
@Component({
  selector: 'oc-app-logo',
  host: { 'aria-hidden': 'true' },
  template: `@if (logo(); as file) {
    <img [src]="'/app-logos/' + file + '.svg'" alt="" />
  } @else {
    <span>{{ name().charAt(0) }}</span>
  }`,
  styles: `
    :host { display: grid; flex: none; place-items: center; width: 44px; aspect-ratio: 1; }
    img { display: block; width: 76%; height: 76%; object-fit: contain; }
    span { display: grid; place-items: center; width: 100%; height: 100%;
      border-radius: var(--oc-radius-card); background: var(--oc-accent-soft);
      color: var(--oc-accent-dark); font-weight: 600; text-transform: uppercase; }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AppLogoComponent {
  /** Use the catalogue name to find the matching logo. */
  readonly name = input.required<string>();
  protected readonly logo = computed(this.resolveLogo.bind(this));

  /** Use the catalogue’s name matching so a shortcut and its tool show the same mark. */
  private resolveLogo() {
    return appLogo(this.name());
  }
}
