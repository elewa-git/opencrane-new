import { ChangeDetectionStrategy, Component } from '@angular/core';
import { NavigationStore } from '../../state/navigation/navigation.store';
import { AppPageComponent } from './app-page.component';

@Component({
  selector: 'app-root',
  imports: [AppPageComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '(window:popstate)': 'navigation.changePage()' },
})
export class AppComponent {
  protected readonly navigation = new NavigationStore();
}
