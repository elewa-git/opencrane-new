/** @file Limit private assistant output to the selected conversation and current visit. */

import { inject, signal } from '@angular/core';
import { chatUpdateKind } from '@opencrane/protocol-chat-feed';
import type { ChatRow } from '@opencrane/protocol-chat-feed/types';
import type { ChatConversation } from '@opencrane/protocol-chat-directory/types';
import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';
import { privateOutputClearedSchema } from '@opencrane/protocol-chat-feed';

import { ConversationEvent } from '@opencrane/protocol-conversations-transcript';
import { AssistantKind, ConversationMode } from '../list/conversation-list.types';
import type { PrivateFrame, PrivateReply } from '../../connection/websocket.types';
import { WebSocketStore } from '../../connection/websocket.store';

interface PersonalSession
{
  selectedConversation(): ChatConversation | undefined;
  memberId(): string;
  assistantId(): string | null;
  denied(): boolean;
}

/** Keep a withdrawal or update tied to the turn and inputs that produced the private reply. */
function sameIdentity(first: PrivateFrame, second: PrivateFrame): boolean
{
  return first.conversationId === second.conversationId && first.turnId === second.turnId
    && first.threadId === second.threadId && first.generation === second.generation
    && first.inputGeneration === second.inputGeneration;
}

/** Withdraw private content as soon as the session, permission or connection changes. */
export class PrivateReplyStore
{
  private readonly socket = inject(WebSocketStore);
  private readonly privateSubscription = this.socket.privateReceived.subscribe(this.receive.bind(this));
  private readonly closeSubscription = this.socket.connectionClosed.subscribe(this.disconnected.bind(this));
  private readonly feedSubscription = this.socket.received.subscribe(this.feedMessage.bind(this));
  private readonly value = signal<PrivateReply | null>(null);
  /** Show only the current private reply while the member retains access. */
  readonly reply = this.value.asReadonly();
  private readonly unavailableTurnIdValue = signal('');
  /** Identify the turn whose private output can no longer be displayed. */
  readonly unavailableTurnId = this.unavailableTurnIdValue.asReadonly();
  private turnId = '';
  private ready = false;
  private projectionGeneration: number | undefined;
  private accepting = false;
  private identity: PrivateFrame | null = null;

  private readonly session: PersonalSession;

  /** Check the current personal session every time a private reply arrives. */
  constructor(session: PersonalSession)
  {
    this.session = session;
  }

  /** Forget private text and stop listening when the workspace goes away. */
  destroy(): void
  {
    this.clear();
    this.privateSubscription.unsubscribe();
    this.closeSubscription.unsubscribe();
    this.feedSubscription.unsubscribe();
  }

  /** Discard the previous reply and wait for a fresh ready message. */
  private disconnected(): void
  {
    this.ready = false;
    this.clear();
  }

  /** Use only the selected conversation to decide when live replies can be shown. */
  private feedMessage(message: ServerMessage): void
  {
    if (!('conversationId' in message))
      return;
    if (message.conversationId !== this.session.selectedConversation()?.conversationId)
      return;
    if (!('position' in message))
      return;
    this.checkProjection(message.generation);
    if (message.type === chatUpdateKind.ready)
      this.ready = true;
  }

  /** Keep private replies out of other chats, shared assistants and disconnected sessions. */
  private isCurrentPersonalSession(frame: PrivateFrame): boolean
  {
    const conversation = this.session.selectedConversation();
    if (this.session.denied() || !this.socket.isConnected())
      return false;
    if (conversation?.mode !== ConversationMode.Assistant || conversation.assistantKind === AssistantKind.Team)
      return false;
    if (conversation.conversationId !== frame.conversationId)
      return false;
    if (conversation.assistantId !== this.session.assistantId())
      return false;
    return conversation.createdBy === this.session.memberId();
  }

  /** Discard private text when the server rebuilds the visible history. */
  checkProjection(generation: number): void
  {
    if (this.projectionGeneration !== undefined && generation !== this.projectionGeneration) {
      this.disconnected();
    }
    this.projectionGeneration = generation;
  }

  /** Keep the reply only while the current personal session still matches its identity. */
  private receive(frame: PrivateFrame): void
  {
    if (!this.isCurrentPersonalSession(frame))
      return;
    if (frame.turnId !== this.turnId)
      return;
    if (this.identity && !sameIdentity(this.identity, frame))
      return;
    if (frame.type === privateOutputClearedSchema.shape.type.value)
    {
      this.unavailableTurnIdValue.set(frame.turnId);
      this.clear();
      return;
    }
    if (!this.accepting || this.identity || frame.data.turnId !== frame.turnId)
      return;
    // Trust the checked server frame for thread and input identity; history omits them.
    const { data: _data, ...identity } = frame;
    this.identity = { ...identity, type: privateOutputClearedSchema.shape.type.value };
    this.value.set(frame);
  }

  /** Accept one private reply after a live turn starts and remove it if the turn is stopped. */
  apply(row: ChatRow, liveStart: boolean): void
  {
    if (row.type === ConversationEvent.Closed) {
      this.clear();
      return;
    }
    const turnId = row.data.turnId;
    if (row.type === ConversationEvent.TurnStarted && turnId && turnId !== this.turnId) {
      this.clear();
      this.turnId = turnId;
      this.accepting = liveStart && this.ready;
    }
    if (turnId !== this.turnId)
      return;
    if (row.type === ConversationEvent.TurnCompleted)
      this.accepting = false;
    if (row.type === ConversationEvent.TurnFailed || row.type === ConversationEvent.StopRequested)
      this.clear();
  }

  /** Remove the text and remember which turn can no longer show its private reply. */
  clear(): void
  {
    const reply = this.value();
    if (reply)
      this.unavailableTurnIdValue.set(reply.turnId);
    this.value.set(null);
    this.identity = null;
    this.accepting = false;
  }
}
