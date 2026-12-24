/** @file Recreate the current page when the browser visits a different address. */

import { ChangeDetectionStrategy, Component } from '@angular/core';
import { NavigationStore } from '../../state/navigation/navigation.store';
import { AppPageComponent } from './navigation/app-page.component';

/** Listen for browser history changes and let the navigation store choose the active page. */
@Component({
  selector: 'app-root',
  imports: [AppPageComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:popstate)': 'navigation.changePage()' },
})
export class AppComponent
{
  protected readonly navigation = new NavigationStore();
}
