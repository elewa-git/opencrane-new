import { effect, signal, type WritableSignal } from '@angular/core';
import { isChatAccessFailure, requestChat } from './chat-session-http';
import { chatContextSchema, type ChatContext, type MemoryAdmission, type ServerMessage } from '@opencrane/protocol';
import type { WebSocketService } from '../core/websocket.service';

export interface AssignmentState {
  memberId: WritableSignal<string>;
  displayName: WritableSignal<string>;
  clearAfterAccessChange(): void;
  assistantId: WritableSignal<string | null>;
  role: WritableSignal<ChatContext['role']>;
  personalConnections: WritableSignal<boolean>;
  memoryAdmission: WritableSignal<MemoryAdmission>;
  selected: WritableSignal<string>;
}

export class PersonalAssignment {
  readonly issue = signal<ChatContext['personalChatIssue']>(undefined);
  readonly checking = signal(false);
  private revision = 0;
  private readonly watching = signal(false);
  private readonly subscription;
  private readonly socket: WebSocketService;
  private readonly state: AssignmentState;

  constructor(socket: WebSocketService, state: AssignmentState) {
    this.socket = socket;
    this.state = state;
    this.subscription = socket.received.subscribe(this.receive.bind(this));
    effect(this.subscribeWhenConnected.bind(this));
  }

  issueFor(team: boolean): ChatContext['personalChatIssue'] {
    const issue = this.issue();
    if (team && issue !== 'read_only') return undefined;
    return issue;
  }

  clear(): void {
    this.revision++;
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

  async recheck(): Promise<void> {
    if (this.checking() || !this.state.memberId()) return;
    const revision = ++this.revision;
    this.checking.set(true);
    try {
      const context = chatContextSchema.parse(await requestChat('/api/chat'));
      if (revision !== this.revision) return;
      if (context.memberId !== this.state.memberId()) {
        this.state.clearAfterAccessChange();
        return;
      }
      this.apply(context);
      if (!this.state.selected()) this.watch();
    } catch (error) {
      if (revision !== this.revision) return;
      if (isChatAccessFailure(error)) {
        this.state.clearAfterAccessChange();
        return;
      }
      this.issue.set('unavailable');
    } finally {
      if (revision === this.revision) this.checking.set(false);
    }
  }

  apply(context: ChatContext): void {
    this.revision++;
    this.checking.set(false);
    this.issue.set(context.personalChatIssue);
    this.state.memberId.set(context.memberId);
    this.state.role.set(context.role);
    this.state.assistantId.set(context.assistantId);
    this.state.personalConnections.set(context.personalConnections === true);
    if (context.memoryAdmission) {
      this.state.memoryAdmission.set(context.memoryAdmission);
    }
  }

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
