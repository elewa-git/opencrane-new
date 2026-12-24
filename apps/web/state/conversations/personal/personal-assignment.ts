/** @file Check the member’s assistant, personal setup and current plan offer. */

import { computed, effect, signal, type Signal, type WritableSignal } from '@angular/core';
import { chatError, isChatAccessFailure, readChatTail, requestChat } from '../requests/chat-session-http';
import { chatContextSchema, currentChatGptUsage, type ChatContext, type ChatConversation,
  type MemoryAdmission, type ServerMessage } from '@opencrane/protocol';
import type { SessionDrafts } from '../session-drafts';
import type { Turn } from '../turns/chat-state.types';
import { ConnectionState, type WebSocketService } from '../../connection/websocket.service';

export interface AssignmentState {
  memberId: WritableSignal<string>;
  displayName: WritableSignal<string>;
  currentRevision(): number;
  clearAfterAccessChange(): void;
  assistantId: WritableSignal<string | null>;
  role: WritableSignal<ChatContext['role']>;
  personalConnections: WritableSignal<boolean>;
  memoryAdmission: WritableSignal<MemoryAdmission>;
  selected: WritableSignal<string>;
  selectedConversation: Signal<ChatConversation | undefined>;
  queued: Signal<boolean>;
  turns: Signal<Turn[]>;
  drafts: SessionDrafts;
}

type Offer = NonNullable<ChatContext['chatGptPlan']> & { trial: boolean };

/** Keep setup current while an assignment or plan response is outstanding. */
export class PersonalAssignmentStore {
  private readonly issueValue = signal<ChatContext['personalChatIssue']>(undefined);
  /** Explain the current setup problem for a personal chat. */
  readonly issue = this.issueValue.asReadonly();
  private readonly checkingValue = signal(false);
  /** Wait for confirmation before accepting a payment choice. */
  readonly checking = this.checkingValue.asReadonly();
  private readonly offer = signal<Offer | undefined>(undefined);
  /** Use a plan only while its offer still belongs to this conversation. */
  readonly plan = computed(this.privatePlan.bind(this));
  /** Show the choice attached to the current draft. */
  readonly payment = computed(this.currentPayment.bind(this));
  /** Expose a refusal only when it belongs to the selected offer. */
  readonly planRefusal = computed(this.matchingRefusal.bind(this));
  /** Explain why the member must choose a plan before sending. */
  readonly paymentIssue = computed(this.paymentBlock.bind(this));
  private revision = 0;
  private readonly watching = signal(false);
  private readonly subscription;
  private readonly socket: WebSocketService;
  private readonly state: AssignmentState;

  /** Follow assignment updates and the member's own plan turns in this workspace. */
  constructor(socket: WebSocketService, state: AssignmentState) {
    this.socket = socket;
    this.state = state;
    this.subscription = socket.received.subscribe(this.receive.bind(this));
    effect(this.subscribeWhenConnected.bind(this));
    effect(this.checkPlanTurn.bind(this));
  }

  /** Only Models can distinguish a lost trial reply from a confirmed plan limit. */
  private checkFailure(turn: Turn): boolean {
    if (turn.state !== 'failed') return false;
    const payment = this.state.drafts.payment();
    if (payment === 'plan') return true;
    return payment === 'test_sent' && turn.reason === 'model_error';
  }

  /** Check the submitted turn once. A failure never authorises a new send. */
  private checkPlanTurn(): void {
    const { drafts } = this.state;
    const pending = drafts.planTurn();
    if (pending?.state !== 'waiting' || this.checking() || !this.plan()) return;
    for (const turn of this.state.turns()) {
      if (turn.author !== 'agent' || turn.id !== pending.id) continue;
      if (drafts.payment() === 'test_sent' && this.plan()?.trial && turn.state === 'done') {
        drafts.planTurn.set(undefined);
      } else if (this.checkFailure(turn)) {
        drafts.planTurn.set({ ...pending, state: 'failed' });
      } else {
        return;
      }
      void this.recheck();
      return;
    }
  }

  /** Never attribute another conversation's refusal to this message. */
  private matchingRefusal() {
    const { drafts } = this.state;
    const turn = drafts.planTurn();
    const plan = this.plan();
    const refusal = plan?.refusal;
    if (turn?.state !== 'checked' || turn.trial !== plan?.trial) return undefined;
    const expectedPayment = turn.trial ? 'refused' : 'plan';
    if (drafts.payment() !== expectedPayment) return undefined;
    if (refusal?.conversationId !== this.state.selected()) return undefined;
    if (refusal.turnId !== turn.id) return undefined;
    return refusal.reason;
  }

  /** Restore only the sender's text from the authorised transcript and preserve any newer draft. */
  private recoverPlanMessage(): void {
    const { drafts } = this.state;
    const failed = drafts.planTurn();
    // A temporary setup failure leaves the original turn pending for Check again.
    if (failed?.state !== 'failed' || this.issue() === 'unavailable') return;
    drafts.planTurn.set({ ...failed, state: 'checked' });
    // A failed test needs a fresh choice even if another session later qualifies the plan.
    if (failed.trial || !this.plan() || this.plan()?.trial) {
      drafts.choosePayment({ payment: 'refused' });
    }
    if (!this.planRefusal() || drafts.text()) return;
    for (const turn of this.state.turns()) {
      if (turn.id === failed.id && turn.author === 'you') {
        drafts.text.set(turn.text);
        return;
      }
    }
  }

  /** Show account details only on a new personal draft or the creator's own assistant chat. */
  private privatePlan(): Offer | undefined {
    if (this.issue() || !this.state.assistantId()) return undefined;
    if (!this.state.selected()) {
      return this.offer();
    }
    const chat = this.state.selectedConversation();
    if (chat?.mode !== 'agent_session' || chat.assistantKind !== 'personal') return undefined;
    if (chat.createdBy !== this.state.memberId() || chat.assistantId !== this.state.assistantId()) {
      return undefined;
    }
    return this.offer();
  }

  /** Show a changed offer without carrying forward the earlier selection. */
  private currentPayment() {
    const { drafts, queued } = this.state;
    const choice = drafts.offerId();
    const plan = this.plan();
    // A queued command keeps its original choice so its receipt can still be checked.
    if (!queued() && choice && plan && choice !== plan.offerId) return 'refused';
    return drafts.payment();
  }

  /** Wait for proof after one test and keep the organisation limit in force for ordinary sends. */
  private paymentBlock(): string {
    const plan = this.plan();
    const { drafts } = this.state;
    if (drafts.planTurn()?.state === 'failed') {
      return 'Checking your ChatGPT plan.';
    }
    if (this.payment() === 'refused') {
      return 'Choose how to pay before sending.';
    }
    if (this.payment() === 'test_sent' && plan?.trial) {
      return 'Check the test result before sending again.';
    }
    if (!plan?.organisationLimitReached || drafts.offerId()) {
      return '';
    }
    if (plan.trial) {
      return 'Test your ChatGPT plan to send a message.';
    }
    return 'Choose your ChatGPT plan to send a message.';
  }

  /** Hold a draft if its selected plan disappears. Never silently change the payer. */
  issueFor(team: boolean): ChatContext['personalChatIssue'] {
    const issue = this.issue();
    const payment = this.state.drafts.payment();
    const plan = this.plan();
    if (payment === 'refused') {
      return issue;
    }
    if (payment !== 'organisation' && !plan) {
      return issue ?? 'unavailable';
    }
    if (team && issue !== 'read_only') return undefined;
    return issue;
  }

  /** Discard the previous member’s identity and capabilities before accepting new session data. */
  clear(): void {
    this.revision++;
    this.offer.set(undefined);
    this.issueValue.set(undefined);
    this.checkingValue.set(false);
    this.watching.set(false);
    this.state.memberId.set('');
    this.state.role.set(undefined);
    this.state.assistantId.set(null);
    this.state.displayName.set('You');
    this.state.memoryAdmission.set({ state: 'disabled', failing: [] });
    this.state.personalConnections.set(false);
  }

  /** Hold the draft and hide the stale account while checking access again. */
  planRefused(): Promise<void> {
    this.state.drafts.choosePayment({ payment: 'refused' });
    // A check started before the refusal cannot confirm access for this recovery.
    this.revision++;
    this.checkingValue.set(false);
    this.offer.set(undefined);
    this.issueValue.set('unavailable');
    return this.recheck();
  }

  /** Access loss applies across the workspace. Keep a temporary failure in the original chat. */
  private checkFailed(error: Error, session: number): void {
    if (isChatAccessFailure(error)) {
      this.state.clearAfterAccessChange();
    } else if (session === this.state.currentRevision()) {
      this.issueValue.set('unavailable');
    }
  }

  /** Recheck access before recovering either an unsaved draft or a refused saved message. */
  private needsHistoryCheck(): boolean {
    const { drafts } = this.state;
    return drafts.payment() === 'refused' || drafts.planTurn()?.state === 'failed';
  }

  /** Confirm the same member and, after a plan refusal, access to this specific conversation. */
  async recheck(): Promise<void> {
    if (this.checking() || !this.state.memberId()) return;
    const revision = ++this.revision;
    const session = this.state.currentRevision();
    const conversation = this.state.selected();
    const refused = this.needsHistoryCheck();
    this.checkingValue.set(true);
    try {
      const context = await requestChat('/api/chat', chatContextSchema);
      if (revision !== this.revision) return;
      if (context.memberId !== this.state.memberId()) {
        this.state.clearAfterAccessChange();
        return;
      }
      if (session !== this.state.currentRevision()) return;
      if (refused) {
        await readChatTail(conversation, 1);
        if (revision !== this.revision || session !== this.state.currentRevision()) return;
      }
      this.applyRecheck(context);
      if (refused) this.recoverPlanMessage();
      if (!this.state.selected()) this.watch();
    } catch (error) {
      if (revision === this.revision) this.checkFailed(chatError.parse(error), session);
    } finally {
      if (revision === this.revision) this.checkingValue.set(false);
    }
  }

  /** A previous refusal describes the failed message. A newer reading can restore allowance. */
  private applyRecheck(context: ChatContext): void {
    const previous = this.plan()?.usage?.checkedAt;
    this.apply(context);
    // Leave a new failure alone until its matching draft has been recovered.
    if (this.planRefusal() !== 'usage_limit') return;
    const usage = currentChatGptUsage(this.plan()?.usage, Math.floor(Date.now() / 1000));
    if (!usage?.windows.length || usage.checkedAt <= (previous ?? 0)) return;
    for (const window of usage.windows) {
      if (window.usedPercent >= 100) return;
    }
    this.state.drafts.planTurn.set(undefined);
  }

  /** Apply one server response to the member’s assistant, access and memory settings together. */
  apply(context: ChatContext): void {
    this.revision++;
    this.checkingValue.set(false);
    this.issueValue.set(context.personalChatIssue);
    const { chatGptPlan, chatGptTrial } = context;
    if (chatGptTrial) {
      this.offer.set({ ...chatGptTrial, trial: true });
    } else if (chatGptPlan) {
      this.offer.set({ ...chatGptPlan, trial: false });
    } else {
      this.offer.set(undefined);
    }
    this.state.memberId.set(context.memberId);
    this.state.role.set(context.role);
    this.state.assistantId.set(context.assistantId);
    this.state.personalConnections.set(context.personalConnections === true);
    if (context.memoryAdmission) {
      this.state.memoryAdmission.set(context.memoryAdmission);
    }
  }

  /** Listen for an assignment only while the member can still receive one automatically. */
  watch(): void {
    if (this.state.assistantId() || !this.state.memberId()
      || this.issue() === 'unassigned' || this.issue() === 'read_only') {
      return;
    }
    this.watching.set(true);
    this.socket.connect();
  }

  /** Leave the previous session before watching for a personal assistant. */
  openDraft(): void {
    this.socket.disconnect();
    this.watch();
  }

  /** Prevent a late assignment or setup response from updating a closed workspace. */
  destroy(): void {
    this.revision++;
    this.watching.set(false);
    this.subscription.unsubscribe();
  }

  /** Ask for the first assignment while the current page is still waiting for it. */
  private subscribeWhenConnected(): void
  {
    if (!this.watching()) {
      return;
    }
    if (this.state.selected()) {
      this.watching.set(false);
      return;
    }
    if (this.socket.state() !== ConnectionState.Open)
      return;
    const subscription = { type: 'subscribe' as const, topic: 'chat-context' as const };
    this.socket.send(subscription);
  }

  /** Stop waiting once a live update assigns an assistant to the current member. */
  private receive(message: ServerMessage): void {
    if (!this.watching() || message.type !== 'context') {
      return;
    }
    if (message.data.memberId !== this.state.memberId()) {
      return;
    }
    if (!message.data.assistantId) return;
    this.apply(message.data);
    this.watching.set(false);
    this.socket.disconnect();
  }
}
