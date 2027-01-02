/** @file Show the chat default and the steps to enable a provider for member chats. */

import { ChangeDetectionStrategy, Component, input, type OnDestroy } from '@angular/core';
import { ProviderChatStore } from '../../../../../../state/models/providers/chat/provider-chat.store';
import type { ProviderRow } from '../../../../../../state/models/providers/requests/provider.types';

/** Send chat choices to the store for this connection and stop checks when the row closes. */
@Component({
  selector: 'oc-provider-chat',
  templateUrl: './provider-chat.component.html',
  styleUrl: './provider-chat.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProviderChatComponent implements OnDestroy
{
  /** Offer the models enabled on this connection. */
  readonly provider = input.required<ProviderRow>();
  /** Prevent changes while the connection has an unresolved operation. */
  readonly connectionLocked = input(false);
  /** Allow an admin to restart setup when the previous choice can be replaced. */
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
