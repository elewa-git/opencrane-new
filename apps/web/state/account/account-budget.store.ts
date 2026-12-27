/** @file Keep the monthly budget in step with the member’s live connection. */

import { afterNextRender, effect, inject, signal, type Signal } from '@angular/core';
import { chatContextSubscribeSchema } from '@opencrane/protocol-connection-socket/context';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';
import type { MemberBudget } from '@opencrane/protocol-models-budgets/types';
import { WebSocketStore } from '../connection/websocket.store';
import { ConnectionState } from '../connection/websocket.types';

/** Request amounts only for a view that displays the member’s own budget. */
const budgetSubscription = {
  type: chatContextSubscribeSchema.shape.type.value,
  topic: chatContextSubscribeSchema.shape.topic.value,
  budget: true,
} as const;

/** Only the member’s chat context can carry their budget. */
const budgetMessage = 'context' satisfies ServerMessage['type'];

/** Keep amounts and refusal state private to the member who opened this budget card. */
export class AccountBudgetStore
{
  private readonly memberId: Signal<string | undefined>;
  private readonly accessRefused: () => void;
  private readonly socket = inject(WebSocketStore);
  private readonly budgetValue = signal<MemberBudget | undefined>(undefined);
  private readonly accessLostValue = signal(false);
  /** Expose the amounts supplied for this member until the connection closes. */
  readonly budget = this.budgetValue.asReadonly();
  /** Stop automatic retries after Server refuses the subscription. */
  readonly accessLost = this.accessLostValue.asReadonly();
  /** Show when a connection attempt has failed and a retry is possible. */
  readonly connectionState = this.socket.state;
  private readonly messages = this.socket.received.subscribe(this.receive.bind(this));
  private readonly refused = this.socket.accessLost.subscribe(this.clearAccess.bind(this));
  private readonly closed = this.socket.connectionClosed.subscribe(this.clearBudget.bind(this));

  /** Start the live budget feed when the card renders and watch for reconnections. */
  constructor(memberId: Signal<string | undefined>, accessRefused: () => void)
  {
    this.memberId = memberId;
    this.accessRefused = accessRefused;
    afterNextRender(this.connect.bind(this));
    effect(this.subscribe.bind(this));
  }

  /** Release the account subscriptions so private updates stop when the card closes. */
  close(): void
  {
    this.messages.unsubscribe();
    this.refused.unsubscribe();
    this.closed.unsubscribe();
    this.socket.disconnect();
  }

  /** Allow reconnection only while the member still has access. */
  connect(): void
  {
    if (this.accessLost())
    {
      return;
    }
    this.socket.connect();
  }

  /** Renew the subscription on each open connection while access remains valid. */
  private subscribe(): void
  {
    if (this.connectionState() === ConnectionState.Open && !this.accessLost())
      this.socket.send(budgetSubscription);
  }

  /** Take the member’s budget only from an authorised context update. */
  private receive(message: ServerMessage): void
  {
    if (this.accessLost() || message.type !== budgetMessage)
    {
      return;
    }
    const memberId = this.memberId();
    if (memberId && message.data.memberId !== memberId)
    {
      this.clearAccess();
      return;
    }
    this.budgetValue.set(message.budget);
  }

  /** Remove stale amounts when the live feed can no longer confirm them. */
  clearBudget(): void
  {
    this.budgetValue.set(undefined);
  }

  /** Ignore late updates after a refusal until the member opens the card again. */
  private clearAccess(): void
  {
    // Keep refusal final until the card is reopened so late updates cannot restore amounts.
    this.accessLostValue.set(true);
    this.clearBudget();
    this.accessRefused();
  }
}
