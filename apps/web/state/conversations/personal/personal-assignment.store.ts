/** @file Check the member’s assistant, personal setup and current plan offer. */

import { computed, effect, signal } from '@angular/core';
import {
  chatContextSchema,
} from '@opencrane/protocol-chat-context';
import type { ChatContext, MemoryAdmission } from '@opencrane/protocol-chat-context/types';
import { currentChatGptUsage } from '@opencrane/protocol-models-chatgpt';
import { ContextMessage } from '@opencrane/protocol-connection-socket/context';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';
import { issues as setupIssue } from '../../../src/app/core/chat/chat-setup.types';
import { currentMemberName } from '../../presentation';
import type { ChatIdentity } from '../requests/chat-session-http.types';
import { chatError, isChatAccessFailure, readChatTail, requestChat } from '../requests/chat-session-http';
import { DraftPayment, PlanProgress } from '../drafts/session-drafts.types';
import { AssistantKind, ConversationMode } from '../list/conversation-list.types';
import {
  memoryAdmissionDisabled, PersonalPlanRefusal, type AssignmentState,
} from './personal-assignment.types';
import { TurnAuthor, TurnState, type Turn } from '../turns/chat-state.types';
import { type WebSocketStore } from '../../connection/websocket.store';
import { ConnectionState } from '../../connection/websocket.types';

const failedModelRequest = 'model_error';

type Offer = NonNullable<ChatContext['chatGptPlan']> & { trial: boolean };

/** Keep setup current while an assignment or plan response is outstanding. */
export class PersonalAssignmentStore
{
  private readonly memberIdValue = signal('');
  /** Identify the sender of this member’s own messages. */
  readonly memberId = this.memberIdValue.asReadonly();
  private readonly displayNameValue = signal(currentMemberName);
  /** Use the member’s checked name in the chat. */
  readonly displayName = this.displayNameValue.asReadonly();
  private readonly personalConnectionsValue = signal(false);
  /** Offer personal connections only when the member may set them up. */
  readonly personalConnections = this.personalConnectionsValue.asReadonly();
  private readonly roleValue = signal<ChatContext['role']>(undefined);
  /** Use the signed-in member’s role from the chat context. */
  readonly role = this.roleValue.asReadonly();
  private readonly assistantIdValue = signal<string | null>(null);
  /** Use the personal assistant assigned to this member, if any. */
  readonly assistantId = this.assistantIdValue.asReadonly();
  private readonly memoryAdmissionValue = signal<MemoryAdmission>({
    state: memoryAdmissionDisabled, failing: ['Private memory checks have not all passed.'],
  });
  /** Keep Memory disabled until the private checks succeed. */
  readonly memoryAdmission = this.memoryAdmissionValue.asReadonly();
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
  private readonly socket: WebSocketStore;
  private readonly state: AssignmentState;

  /** Follow assignment updates and the member's own plan turns in this workspace. */
  constructor(socket: WebSocketStore, state: AssignmentState)
  {
    this.socket = socket;
    this.state = state;
    this.subscription = socket.received.subscribe(this.receive.bind(this));
    effect(this.subscribeWhenConnected.bind(this));
    effect(this.checkPlanTurn.bind(this));
  }

  /** Only Models can distinguish a lost trial reply from a confirmed plan limit. */
  private checkFailure(turn: Turn): boolean
  {
    if (turn.state !== TurnState.Failed)
      return false;
    const payment = this.state.drafts.payment();
    if (payment === DraftPayment.Plan)
      return true;
    return payment === DraftPayment.TrialSent && turn.reason === failedModelRequest;
  }

  /** Check the submitted turn once. A failure never authorises a new send. */
  private checkPlanTurn(): void
  {
    const { drafts } = this.state;
    const pending = drafts.planTurn();
    if (pending?.state !== PlanProgress.Waiting || this.checking() || !this.plan())
      return;
    for (const turn of this.state.turns()) {
      if (turn.author !== TurnAuthor.Assistant || turn.id !== pending.id)
        continue;
      if (drafts.payment() === DraftPayment.TrialSent && this.plan()?.trial && turn.state === TurnState.Done) {
        drafts.clearPlanTurn();
      } else if (this.checkFailure(turn)) {
        drafts.updatePlanTurn({ ...pending, state: PlanProgress.Failed });
      } else {
        return;
      }
      void this.recheck();
      return;
    }
  }

  /** Never attribute another conversation's refusal to this message. */
  private matchingRefusal()
  {
    const { drafts } = this.state;
    const turn = drafts.planTurn();
    const plan = this.plan();
    const refusal = plan?.refusal;
    if (turn?.state !== PlanProgress.Checked || turn.trial !== plan?.trial)
      return undefined;
    const expectedPayment = turn.trial ? DraftPayment.Refused : DraftPayment.Plan;
    if (drafts.payment() !== expectedPayment)
      return undefined;
    if (refusal?.conversationId !== this.state.selected())
      return undefined;
    if (refusal.turnId !== turn.id)
      return undefined;
    return refusal.reason;
  }

  /** Restore only the sender's text from the authorised transcript and preserve any newer draft. */
  private recoverPlanMessage(): void
  {
    const { drafts } = this.state;
    const failed = drafts.planTurn();
    // A temporary setup failure leaves the original turn pending for Check again.
    if (failed?.state !== PlanProgress.Failed || this.issue() === setupIssue.unavailable)
      return;
    drafts.updatePlanTurn({ ...failed, state: PlanProgress.Checked });
    // A failed test needs a fresh choice even if another session later qualifies the plan.
    if (failed.trial || !this.plan() || this.plan()?.trial) {
      drafts.choosePayment({ payment: DraftPayment.Refused });
    }
    if (!this.planRefusal() || drafts.text())
      return;
    for (const turn of this.state.turns()) {
      if (turn.id === failed.id && turn.author === TurnAuthor.You) {
        drafts.edit(turn.text);
        return;
      }
    }
  }

  /** Show account details only on a new personal draft or the creator's own assistant chat. */
  private privatePlan(): Offer | undefined
  {
    if (this.issue() || !this.assistantId())
      return undefined;
    if (!this.state.selected()) {
      return this.offer();
    }
    const chat = this.state.selectedConversation();
    if (chat?.mode !== ConversationMode.Assistant || chat.assistantKind !== AssistantKind.Personal)
      return undefined;
    if (chat.createdBy !== this.memberId() || chat.assistantId !== this.assistantId()) {
      return undefined;
    }
    return this.offer();
  }

  /** Show a changed offer without carrying forward the earlier selection. */
  private currentPayment()
  {
    const { drafts, queued } = this.state;
    const choice = drafts.offerId();
    const plan = this.plan();
    // A queued command keeps its original choice so its receipt can still be checked.
    if (!queued() && choice && plan && choice !== plan.offerId)
      return DraftPayment.Refused;
    return drafts.payment();
  }

  /** Wait for proof after one test and keep the organisation limit in force for ordinary sends. */
  private paymentBlock(): string
  {
    const plan = this.plan();
    const { drafts } = this.state;
    if (drafts.planTurn()?.state === PlanProgress.Failed) {
      return 'Checking your ChatGPT plan.';
    }
    if (this.payment() === DraftPayment.Refused) {
      return 'Choose how to pay before sending.';
    }
    if (this.payment() === DraftPayment.TrialSent && plan?.trial) {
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
  issueFor(team: boolean): ChatContext['personalChatIssue']
  {
    const issue = this.issue();
    const payment = this.state.drafts.payment();
    const plan = this.plan();
    if (payment === DraftPayment.Refused) {
      return issue;
    }
    if (payment !== DraftPayment.Organisation && !plan) {
      return issue ?? setupIssue.unavailable;
    }
    if (team && issue !== setupIssue.read_only)
      return undefined;
    return issue;
  }

  /** Discard the previous member’s identity and capabilities before accepting new session data. */
  clear(): void
  {
    this.revision++;
    this.offer.set(undefined);
    this.issueValue.set(undefined);
    this.checkingValue.set(false);
    this.watching.set(false);
    this.memberIdValue.set('');
    this.roleValue.set(undefined);
    this.assistantIdValue.set(null);
    this.displayNameValue.set(currentMemberName);
    this.memoryAdmissionValue.set({ state: memoryAdmissionDisabled, failing: [] });
    this.personalConnectionsValue.set(false);
  }

  /** Hold the draft and hide the stale account while checking access again. */
  planRefused(): Promise<void>
  {
    this.state.drafts.choosePayment({ payment: DraftPayment.Refused });
    // A check started before the refusal cannot confirm access for this recovery.
    this.revision++;
    this.checkingValue.set(false);
    this.offer.set(undefined);
    this.issueValue.set(setupIssue.unavailable);
    return this.recheck();
  }

  /** Access loss applies across the workspace. Keep a temporary failure in the original chat. */
  private checkFailed(error: Error, session: number): void
  {
    if (isChatAccessFailure(error)) {
      this.state.clearAfterAccessChange();
    } else if (session === this.state.currentRevision()) {
      this.issueValue.set(setupIssue.unavailable);
    }
  }

  /** Recheck access before recovering either an unsaved draft or a refused saved message. */
  private needsHistoryCheck(): boolean
  {
    const { drafts } = this.state;
    return drafts.payment() === DraftPayment.Refused || drafts.planTurn()?.state === PlanProgress.Failed;
  }

  /** Confirm the same member and, after a plan refusal, access to this specific conversation. */
  async recheck(): Promise<void>
  {
    if (this.checking() || !this.memberId())
      return;
    const revision = ++this.revision;
    const session = this.state.currentRevision();
    const conversation = this.state.selected();
    const refused = this.needsHistoryCheck();
    this.checkingValue.set(true);
    try {
      const context = await requestChat('/api/chat', chatContextSchema);
      if (revision !== this.revision)
        return;
      if (context.memberId !== this.memberId()) {
        this.state.clearAfterAccessChange();
        return;
      }
      if (session !== this.state.currentRevision())
        return;
      if (refused) {
        await readChatTail(conversation, 1);
        if (revision !== this.revision || session !== this.state.currentRevision())
          return;
      }
      this.applyRecheck(context);
      if (refused)
        this.recoverPlanMessage();
      if (!this.state.selected())
        this.watch();
    } catch (error) {
      if (revision === this.revision)
        this.checkFailed(chatError.parse(error), session);
    } finally {
      if (revision === this.revision)
        this.checkingValue.set(false);
    }
  }

  /** A previous refusal describes the failed message. A newer reading can restore allowance. */
  private applyRecheck(context: ChatContext): void
  {
    const previous = this.plan()?.usage?.checkedAt;
    this.apply(context);
    // Leave a new failure alone until its matching draft has been recovered.
    if (this.planRefusal() !== PersonalPlanRefusal.usage_limit)
      return;
    const usage = currentChatGptUsage(this.plan()?.usage, Math.floor(Date.now() / 1000));
    if (!usage?.windows.length || usage.checkedAt <= (previous ?? 0))
      return;
    for (const window of usage.windows) {
      if (window.usedPercent >= 100)
        return;
    }
    this.state.drafts.clearPlanTurn();
  }

  /** Accept a checked chat context and its account name together on the first read. */
  applyIdentity(identity: ChatIdentity): void
  {
    this.apply(identity.context);
    this.displayNameValue.set(identity.displayName);
  }

  /** Apply one server response to the member’s assistant, access and memory settings together. */
  apply(context: ChatContext): void
  {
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
    this.memberIdValue.set(context.memberId);
    this.roleValue.set(context.role);
    this.assistantIdValue.set(context.assistantId);
    this.personalConnectionsValue.set(context.personalConnections === true);
    if (context.memoryAdmission) {
      this.memoryAdmissionValue.set(context.memoryAdmission);
    }
  }

  /** Listen for an assignment only while the member can still receive one automatically. */
  watch(): void
  {
    if (this.assistantId() || !this.memberId()
      || this.issue() === setupIssue.unassigned || this.issue() === setupIssue.read_only) {
      return;
    }
    this.watching.set(true);
    this.socket.connect();
  }

  /** Leave the previous session before watching for a personal assistant. */
  openDraft(): void
  {
    this.socket.disconnect();
    this.watch();
  }

  /** Prevent a late assignment or setup response from updating a closed workspace. */
  destroy(): void
  {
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
    const subscription = { type: ContextMessage.Subscribe, topic: ContextMessage.Topic };
    this.socket.send(subscription);
  }

  /** Stop waiting once a live update assigns an assistant to the current member. */
  private receive(message: ServerMessage): void
  {
    if (!this.watching() || message.type !== ContextMessage.Update) {
      return;
    }
    if (message.data.memberId !== this.memberId()) {
      return;
    }
    if (!message.data.assistantId)
      return;
    this.apply(message.data);
    this.watching.set(false);
    this.socket.disconnect();
  }
}
