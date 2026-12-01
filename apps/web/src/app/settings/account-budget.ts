import {
  afterNextRender, ChangeDetectionStrategy, Component, effect, inject, signal, type OnDestroy,
} from '@angular/core';
import type { MemberBudget, ServerMessage } from '@opencrane/protocol';
import { WebSocketService } from '../core/websocket.service';
import { SharedState } from '../shared-state/shared-state';
import { money } from '../spending/spending-money';

const budgetSubscription = { type: 'subscribe', topic: 'chat-context', budget: true } as const;
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});

@Component({
  selector: 'oc-account-budget',
  imports: [SharedState],
  providers: [WebSocketService],
  templateUrl: './account-budget.html',
  styleUrl: './account-budget.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountBudget implements OnDestroy {
  private readonly socket = inject(WebSocketService);
  protected readonly budget = signal<MemberBudget | undefined>(undefined);
  protected readonly accessLost = signal(false);
  protected readonly connectionState = this.socket.state;
  protected readonly money = money;
  private readonly messages = this.socket.received.subscribe(this.receive.bind(this));
  private readonly refused = this.socket.accessLost.subscribe(this.clearAccess.bind(this));
  private readonly closed = this.socket.connectionClosed.subscribe(this.clearBudget.bind(this));

  constructor() {
    afterNextRender(this.connect.bind(this));
    effect(this.subscribe.bind(this));
  }

  ngOnDestroy(): void {
    this.messages.unsubscribe();
    this.refused.unsubscribe();
    this.closed.unsubscribe();
    this.socket.disconnect();
  }

  protected connect(): void {
    if (this.accessLost()) {
      return;
    }
    this.socket.connect();
  }

  protected resetDate(resetAt: string): string {
    return dateFormat.format(new Date(resetAt));
  }

  private subscribe(): void {
    if (this.connectionState() === 'open' && !this.accessLost()) {
      this.socket.send(budgetSubscription);
    }
  }

  private receive(message: ServerMessage): void {
    if (this.accessLost() || message.type !== 'context') {
      return;
    }
    this.budget.set(message.budget);
  }

  private clearBudget(): void {
    this.budget.set(undefined);
  }

  private clearAccess(): void {
    // Keep refusal final until the card is reopened so late updates cannot restore amounts.
    this.accessLost.set(true);
    this.clearBudget();
  }
}
