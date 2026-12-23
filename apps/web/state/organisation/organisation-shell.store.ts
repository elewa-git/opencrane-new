import { computed, effect, signal, type Signal } from '@angular/core';
import { organisationPages, type OrganisationPage } from '../navigation/organisation-pages';

/** Keep the phone menu and the desktop links in step as access changes. */
export class OrganisationShellStore
{

  /** Stop showing destinations as soon as the server refuses access. */
  private readonly accessLost: Signal<boolean>;

  /** Use the most recent list supplied by the active page. */
  private readonly permittedPages: Signal<readonly OrganisationPage[] | undefined>;

  /** Keep the open state local to this visit to organisation settings. */
  private readonly menuOpenValue = signal(false);

  /** Tell the menu and its button whether the phone menu is visible. */
  readonly menuOpen = this.menuOpenValue.asReadonly();

  /** Offer the same destinations in both layouts. */
  readonly pages = computed(this.availablePages.bind(this));

  /** Watch the frame inputs for as long as Angular keeps the frame. */
  constructor(accessLost: Signal<boolean>, permittedPages: Signal<readonly OrganisationPage[] | undefined>)
  {
    this.accessLost = accessLost;
    this.permittedPages = permittedPages;
    effect(this.closeUnavailableMenu.bind(this));
  }

  /** Keep the usual order and honour each page's decision to narrow the list. */
  private availablePages(): readonly (typeof organisationPages)[number][]
  {
    const permitted = this.permittedPages();
    if (this.accessLost())
      return [];
    if (permitted === undefined)
      return organisationPages;

    const permittedIds = permitted;

    /** Match the page ID so changes to labels do not change access. */
    function isPermitted(page: (typeof organisationPages)[number]): boolean
    {
      return permittedIds.includes(page.id);
    }

    return organisationPages.filter(isPermitted);
  }

  /** Close the phone menu as soon as it loses all permitted destinations. */
  private closeUnavailableMenu(): void
  {
    if (this.accessLost() || this.pages().length === 0)
      this.closeMenu();
  }

  /** Reveal the phone navigation on request. */
  openMenu(): void
  {
    this.menuOpenValue.set(true);
  }

  /** Dismiss the phone navigation when leaving it or moving to a larger screen. */
  closeMenu(): void
  {
    this.menuOpenValue.set(false);
  }
}
