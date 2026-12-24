/** @file Link the personal settings pages on desktop and phone. */

import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { PhoneMenuStore } from '../../../../state/navigation/phone-menu.store';
import { NavigationMenuComponent } from '../../elements/dialogs/navigation-menu.component';
import { PaperSurface } from '../../elements/paper';
import { BrandMarkComponent } from '../../elements/brand-mark.component';
import {
  personalSettingsPages, personalSettingsPageLabel, toolsConversation, workspaceLink,
} from '../../../../state/navigation/personal-pages';
import type { PersonalSettingsPage } from '../../../../state/navigation/personal-pages.types';

/** Keep the selected page and the phone menu in step with personal navigation. */
@Component({
  selector: 'oc-personal-settings-shell',
  imports: [NavigationMenuComponent, PaperSurface, BrandMarkComponent],
  templateUrl: './personal-settings-shell.component.html',
  styleUrls: ['../../elements/shell.css', './personal-settings-shell.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:resize)': 'menu.resized()' },
})
export class PersonalSettingsShellComponent
{
  /** Mark the page that is currently open in the personal settings menu. */
  readonly activePage = input<PersonalSettingsPage>();
  protected readonly pages = personalSettingsPages;
  protected readonly workspace = workspaceLink(toolsConversation());
  protected readonly menu = new PhoneMenuStore();

  /** Use the settings title when no personal page matches this address. */
  protected pageLabel(): string
  {
    if (!this.activePage())
    {
      return 'Settings';
    }
    return personalSettingsPageLabel(this.activePage());
  }
}
