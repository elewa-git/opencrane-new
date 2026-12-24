import { ChangeDetectionStrategy, Component, input, type OnDestroy } from '@angular/core';
import { ProviderChatStore } from '../../../../../state/models/providers/chat/provider-chat.store';
import type { ProviderRow } from '../../../../../state/models/providers/requests/provider.types';

@Component({
  selector: 'oc-provider-chat',
  templateUrl: './provider-chat.component.html',
  styleUrls: ['./model-registry.component.css', './provider-chat.component.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProviderChatComponent implements OnDestroy
{
  readonly provider = input.required<ProviderRow>();
  readonly connectionLocked = input(false);
  readonly canStartOver = input(false);
  protected readonly store = new ProviderChatStore(
    this.provider, this.connectionLocked, this.canStartOver,
  );

  /** Forward only the selected model id from the provider’s list. */
  protected chooseModel(event: Event): void
  {
    if (event.target instanceof HTMLSelectElement)
      this.store.chooseModel(event.target.value);
  }

  /** Stop pending reads and changes when Angular removes this row. */
  ngOnDestroy(): void
  {
    this.store.close();
  }
}
