/** @file Keep organisation navigation in step with the permissions of the active page. */

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import {
  organisationPageLabel,
} from '../../../../../state/navigation/organisation/organisation-pages';
import type { OrganisationPage } from '../../../../../state/navigation/organisation/organisation-pages.types';
import { OrganisationShellStore } from '../../../../../state/organisation/organisation-shell.store';
import { BrandMarkComponent } from '../../../elements/appearance/brand-mark.component';
import { NavigationMenuComponent } from '../../../elements/dialogs/menu/navigation-menu.component';
import { PaperSurface } from '../../../elements/appearance/paper';

/** Frame the active organisation page with desktop and phone navigation. */
@Component({
  selector: 'oc-organisation-shell',
  imports: [NavigationMenuComponent, PaperSurface, BrandMarkComponent],
  templateUrl: './organisation-shell.component.html',
  styleUrls: ['../../../elements/shell.css', './organisation-shell.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:resize)': 'store.menu.resized()' },
})
export class OrganisationShellComponent
{

  /** Mark the current destination in both menus. */
  readonly activePage = input<OrganisationPage>();

  /** Show the organisation named by the active page. */
  readonly organisationName = input('Your organisation');

  /** Hide navigation after a refusal. */
  readonly accessLost = input(false);

  /** Limit both menus to the destinations the page permits. */
  readonly permittedPages = input<readonly OrganisationPage[] | undefined>();

  /** Discard the phone menu when Angular replaces this frame. */
  protected readonly store = new OrganisationShellStore(this.accessLost, this.permittedPages);

  /** Keep a heading on the phone even when the requested page is unknown. */
  protected pageLabel(): string
  {
    return organisationPageLabel(this.activePage()) ?? 'Organisation settings';
  }
}
