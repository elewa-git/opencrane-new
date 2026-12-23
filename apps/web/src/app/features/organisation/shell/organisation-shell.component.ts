import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import {
  organisationPageLabel, type OrganisationPage,
} from '../../../../../state/navigation/organisation-pages';
import { OrganisationShellStore } from '../../../../../state/organisation/organisation-shell.store';
import { BrandMark } from '../../../ui/brand-mark';
import { NavigationMenu } from '../../../ui/navigation-menu';
import { PaperSurface } from '../../../ui/paper';

/** Match the phone layout in the frame stylesheet. */
const phoneMaxWidth = 700;

/** Frame the active organisation page with desktop and phone navigation. */
@Component({
  selector: 'oc-organisation-shell',
  imports: [NavigationMenu, PaperSurface, BrandMark],
  templateUrl: './organisation-shell.component.html',
  styleUrls: ['../../../ui/shell.css', './organisation-shell.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:resize)': 'resized()' },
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

  /** Close the phone menu when the desktop navigation becomes visible. */
  protected resized(): void
  {
    if (globalThis.innerWidth > phoneMaxWidth) {
      this.store.closeMenu();
    }
  }
}
