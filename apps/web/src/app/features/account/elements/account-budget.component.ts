import {
  afterNextRender, ChangeDetectionStrategy, Component, effect, inject, input, output, signal,
  type OnChanges, type OnDestroy,
} from '@angular/core';
import type { MemberBudget, ServerMessage } from '@opencrane/protocol';
import { ConnectionState, WebSocketService } from '../../../../../state/connection/websocket.service';
import { SharedState } from '../../../shared-state/shared-state';
import { money } from '../../../elements/spending-money';

const budgetSubscription = { type: 'subscribe', topic: 'chat-context', budget: true } as const;
const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
});

@Component({
  selector: 'oc-account-budget',
  imports: [SharedState],
  providers: [WebSocketService],
  templateUrl: './account-budget.component.html',
  styleUrl: './account-budget.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountBudget implements OnChanges, OnDestroy {
  readonly accessRefused = output<void>();
  private readonly socket = inject(WebSocketService);
  readonly memberId = input<string>();
  readonly budget = signal<MemberBudget | undefined>(undefined);
  protected readonly accessLost = signal(false);
  protected readonly connectionState = this.socket.state;
  /** Use the same connection states when showing a retry. */
  protected readonly connection = ConnectionState;
  protected readonly money = money;
  private readonly messages = this.socket.received.subscribe(this.receive.bind(this));
  private readonly refused = this.socket.accessLost.subscribe(this.clearAccess.bind(this));
  private readonly closed = this.socket.connectionClosed.subscribe(this.clearBudget.bind(this));

  /** Start the live budget feed when the card renders and watch for reconnections. */
  constructor() {
    afterNextRender(this.connect.bind(this));
    effect(this.subscribe.bind(this));
  }

  /** Hide the last member's amounts before displaying a different workspace identity. */
  ngOnChanges(): void {
    this.clearBudget();
  }

  /** Release the account subscriptions so private updates stop when the card closes. */
  ngOnDestroy(): void {
    this.messages.unsubscribe();
    this.refused.unsubscribe();
    this.closed.unsubscribe();
    this.socket.disconnect();
  }

  /** Allow reconnection only while the member still has access. */
  protected connect(): void {
    if (this.accessLost()) {
      return;
    }
    this.socket.connect();
  }

  /** Show the reset instant in the same format as other dates on the account card. */
  protected resetDate(resetAt: string): string {
    return dateFormat.format(new Date(resetAt));
  }

  /** Renew the subscription on each open connection while access remains valid. */
  private subscribe(): void
  {
    if (this.connectionState() === ConnectionState.Open && !this.accessLost())
      this.socket.send(budgetSubscription);
  }

  /** Take the member’s budget only from an authorised context update. */
  private receive(message: ServerMessage): void {
    if (this.accessLost() || message.type !== 'context') {
      return;
    }
    const memberId = this.memberId();
    if (memberId && message.data.memberId !== memberId) {
      this.clearAccess();
      return;
    }
    this.budget.set(message.budget);
  }

  /** Remove stale amounts when the live feed can no longer confirm them. */
  private clearBudget(): void {
    this.budget.set(undefined);
  }

  /** Ignore late updates after a refusal until the member opens the card again. */
  private clearAccess(): void {
    // Keep refusal final until the card is reopened so late updates cannot restore amounts.
    this.accessLost.set(true);
    this.clearBudget();
    this.accessRefused.emit();
  }
}
