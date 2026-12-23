import { ChangeDetectionStrategy, Component, input, signal } from '@angular/core';
import { NavigationMenu } from '../../ui/navigation-menu';
import { PaperSurface } from '../../ui/paper';
import { BrandMark } from '../../ui/brand-mark';
import {
  personalSettingsPages, personalSettingsPageLabel, toolsConversation, workspaceLink,
  type PersonalSettingsPage,
} from '../../../../state/navigation/personal-pages';

@Component({
  selector: 'oc-personal-settings-shell',
  imports: [NavigationMenu, PaperSurface, BrandMark],
  templateUrl: './personal-settings-shell.component.html',
  styleUrls: ['../../ui/shell.css', './personal-settings-shell.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:resize)': 'resized()' },
})
export class PersonalSettingsShell {
  readonly activePage = input<PersonalSettingsPage>();
  protected readonly pages = personalSettingsPages;
  protected readonly workspace = workspaceLink(toolsConversation());
  protected readonly menuOpen = signal(false);

  /** Use the settings title when no personal page matches this address. */
  protected pageLabel(): string {
    if (!this.activePage()) {
      return 'Settings';
    }
    return personalSettingsPageLabel(this.activePage());
  }

  /** Close the phone menu when the full navigation becomes visible. */
  protected resized(): void {
    if (globalThis.innerWidth > 700) {
      this.menuOpen.set(false);
    }
  }
}
