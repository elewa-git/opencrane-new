import { computed, effect, signal, type Signal, type WritableSignal } from '@angular/core';
import { isChatAccessFailure, readChatTail, requestChat } from './chat-session-http';
import { chatContextSchema, type ChatContext, type ChatConversation,
  type MemoryAdmission, type ServerMessage } from '@opencrane/protocol';
import type { SessionDrafts } from './session-drafts';
import type { Turn } from './chat-state';
import type { WebSocketService } from '../core/websocket.service';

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
  turns: Signal<Turn[]>;
  drafts: SessionDrafts;
}

type Offer = NonNullable<ChatContext['chatGptPlan']> & { trial: boolean };

export class PersonalAssignment {
  readonly issue = signal<ChatContext['personalChatIssue']>(undefined);
  readonly checking = signal(false);
  private readonly offer = signal<Offer | undefined>(undefined);
  readonly plan = computed(this.privatePlan.bind(this));
  readonly paymentIssue = computed(this.paymentBlock.bind(this));
  private revision = 0;
  private readonly watching = signal(false);
  private readonly subscription;
  private readonly socket: WebSocketService;
  private readonly state: AssignmentState;

  /** Follow assignment updates and completed plan tests for this workspace. */
  constructor(socket: WebSocketService, state: AssignmentState) {
    this.socket = socket;
    this.state = state;
    this.subscription = socket.received.subscribe(this.receive.bind(this));
    effect(this.subscribeWhenConnected.bind(this));
    effect(this.checkCompletedTrial.bind(this));
  }

  /** Ask the server once for the payer choice after this draft's own test succeeds. */
  private checkCompletedTrial(): void {
    const { drafts } = this.state;
    const id = drafts.trialTurnId();
    if (!id || drafts.payment() !== 'test_sent' || !this.plan()?.trial || this.checking()) return;
    for (const turn of this.state.turns()) {
      if (turn.author !== 'agent' || turn.id !== id) continue;
      if (turn.state !== 'done') return;
      drafts.trialTurnId.set('');
      void this.recheck(this.state.currentRevision());
      return;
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

  /** Wait for proof after one test and keep the organisation limit in force for ordinary sends. */
  private paymentBlock(): string {
    const plan = this.plan();
    const { drafts } = this.state;
    if (drafts.payment() === 'refused') {
      return 'Choose how to pay before sending.';
    }
    if (drafts.payment() === 'test_sent' && plan?.trial) {
      return 'Check the test result before sending again.';
    }
    if (!plan?.organisationLimitReached || drafts.usesChatGptPlan()) {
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
    if (payment === 'plan' && plan?.trial) {
      return 'unavailable';
    }
    if (team && issue !== 'read_only') return undefined;
    return issue;
  }

  /** Discard the previous member’s identity and capabilities before accepting new session data. */
  clear(): void {
    this.revision++;
    this.offer.set(undefined);
    this.issue.set(undefined);
    this.checking.set(false);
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
    this.state.drafts.payment.set('refused');
    this.offer.set(undefined);
    this.issue.set('unavailable');
    return this.recheck();
  }

  /** Discard late test results on navigation. Access loss still applies to the whole workspace. */
  private leftTrial(trialSession?: number): boolean {
    return trialSession !== undefined && trialSession !== this.state.currentRevision();
  }

  /** Confirm the same member and, after a plan refusal, access to this specific conversation. */
  async recheck(trialSession?: number): Promise<void> {
    if (this.checking() || !this.state.memberId()) return;
    const revision = ++this.revision;
    const conversation = this.state.selected();
    const refused = this.state.drafts.payment() === 'refused';
    this.checking.set(true);
    try {
      const context = chatContextSchema.parse(await requestChat('/api/chat'));
      if (revision !== this.revision) return;
      if (context.memberId !== this.state.memberId()) {
        this.state.clearAfterAccessChange();
        return;
      }
      if (this.leftTrial(trialSession)) return;
      if (refused) {
        await readChatTail(conversation, 1);
        if (revision !== this.revision) return;
      }
      this.apply(context);
      if (!this.state.selected()) this.watch();
    } catch (error) {
      if (revision !== this.revision) return;
      if (isChatAccessFailure(error)) {
        this.state.clearAfterAccessChange();
        return;
      }
      if (!this.leftTrial(trialSession)) this.issue.set('unavailable');
    } finally {
      if (revision === this.revision) this.checking.set(false);
    }
  }

  /** Apply one server response to the member’s assistant, access and memory settings together. */
  apply(context: ChatContext): void {
    this.revision++;
    this.checking.set(false);
    this.issue.set(context.personalChatIssue);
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

  private subscribeWhenConnected(): void {
    if (!this.watching()) {
      return;
    }
    if (this.state.selected()) {
      this.watching.set(false);
      return;
    }
    if (this.socket.state() !== 'open') {
      return;
    }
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
