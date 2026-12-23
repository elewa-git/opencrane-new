import { signal } from '@angular/core';
import { chatParticipantCommandSchema } from '@opencrane/protocol';
import { z } from 'zod';
import {
  changeParticipant, checkDirectChange, fetchParticipants, searchColleagues,
} from '../../../state/conversations/direct/chat-api';
import {
  ParticipantEvent, type ParticipantChange,
} from '../../../state/conversations/direct-update.types';
import type { Colleague } from '../../../state/conversations/recipient-picker.types';
import { newDirectCommandId } from '../../../state/conversations/direct/command-id';

type State = 'closed' | 'loading' | 'ready' | 'applying' | 'unknown' | 'failed';
type Action = z.infer<typeof chatParticipantCommandSchema>['action'];
type Change = { action: 'add' | 'remove'; participantId: string } | { action: 'leave' };

function isColleague(memberId: string, person: Colleague): boolean {
  return person.memberId === memberId;
}

function memberIdOf(person: { memberId: string }): string {
  return person.memberId;
}

function isNotParticipant(
  participantId: string, person: { memberId: string },
): boolean {
  return person.memberId !== participantId;
}

function isNotPresent(present: Set<string>, person: Colleague): boolean {
  return !present.has(person.memberId);
}

export class DirectChatParticipants {
  readonly state = signal<State>('closed');
  readonly rows = signal<{ memberId: string; displayName: string | null }[]>([]);
  readonly query = signal('');
  readonly eligibleColleagues = signal<Colleague[]>([]);
  readonly nextColleagueCursor = signal<string | null>('');
  readonly colleagueSearchState = signal<'idle' | 'loading' | 'failed' | 'ready'>('idle');
  readonly notice = signal('');
  readonly commandId = signal('');
  readonly action = signal<Action | ''>('');
  readonly accessPosition = signal(0);
  readonly canManage = signal(false);
  readonly canLeave = signal(false);
  readonly checking = signal(false);
  readonly stale = signal<Colleague | undefined>(undefined);
  private request: AbortController | undefined;
  private colleagueSearchRequest: AbortController | undefined;
  private readonly conversationId: () => string;
  private readonly colleagues: () => Colleague[];
  private readonly readAllowed: () => boolean;
  private readonly refreshColleagues: () => Promise<void>;
  private readonly accessChanged: () => void;

  constructor(conversationId: () => string, colleagues: () => Colleague[],
    readAllowed: () => boolean, refreshColleagues: () => Promise<void>,
    accessChanged: () => void) {
    this.conversationId = conversationId;
    this.colleagues = colleagues;
    this.readAllowed = readAllowed;
    this.refreshColleagues = refreshColleagues;
    this.accessChanged = accessChanged;
  }

  async open(): Promise<void> {
    if (this.commandId()) {
      this.state.set('unknown');
      this.notice.set('The result is unknown. Check the original change status.');
      return;
    }
    this.state.set('loading');
    this.notice.set('');
    this.stale.set(undefined);
    this.query.set('');
    await this.read();
    if (this.state() === 'ready' && this.canManage()) await this.searchEligible();
  }

  close(): void {
    this.state.set('closed');
  }

  reset(): void {
    this.request?.abort();
    this.colleagueSearchRequest?.abort();
    this.state.set('closed');
    this.rows.set([]);
    this.commandId.set('');
    this.action.set('');
    this.accessPosition.set(0);
    this.canManage.set(false);
    this.canLeave.set(false);
    this.checking.set(false);
    this.notice.set('');
    this.query.set('');
    this.eligibleColleagues.set([]);
    this.nextColleagueCursor.set('');
    this.colleagueSearchState.set('idle');
    this.stale.set(undefined);
  }

  eligible(): Colleague[] {
    const memberIds = this.rows().map(memberIdOf);
    const present = new Set(memberIds);
    const stale = this.stale();
    if (stale) present.add(stale.memberId);
    return this.eligibleColleagues().filter(isNotPresent.bind(null, present));
  }

  setQuery(query: string): void {
    this.query.set(query);
    this.eligibleColleagues.set([]);
    this.nextColleagueCursor.set('');
    void this.searchEligible();
  }

  async loadMoreEligible(): Promise<void> {
    if (this.colleagueSearchState() === 'loading' || !this.nextColleagueCursor()) return;
    await this.searchEligible(this.nextColleagueCursor() ?? undefined);
  }

  async add(memberId: string): Promise<void> {
    await this.send({ action: 'add', participantId: memberId });
  }

  async remove(memberId: string): Promise<void> {
    await this.send({ action: 'remove', participantId: memberId });
  }

  async leave(): Promise<void> {
    await this.send({ action: 'leave' });
  }

  /** Keep the participant drawer aligned with the live changes accepted by the conversation. */
  applyEvent(change: ParticipantChange): void
  {
    const participantId = change.participantId;
    // Stop an older participant read from undoing a change that just arrived live.
    this.request?.abort();
    const participants = this.rows();
    if (change.type === ParticipantEvent.Removed) {
      this.rows.set(participants.filter(isNotParticipant.bind(null, participantId)));
      return;
    }
    if (participants.some(isColleague.bind(null, participantId)))
      return;
    const colleague = this.colleagues().find(isColleague.bind(null, participantId));
    this.rows.set([...participants, {
      memberId: participantId,
      displayName: colleague?.displayName ?? null,
    }]);
  }

  async refreshCurrent(): Promise<void> {
    const conversationId = this.conversationId();
    if (!conversationId || this.state() === 'closed' || !this.readAllowed()) return;
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    const result = await fetchParticipants(conversationId, request.signal);
    if (request.signal.aborted || conversationId !== this.conversationId()
      || !this.readAllowed()) return;
    if (result.kind === 'access_changed') {
      this.accessChanged();
      return;
    }
    if (result.kind !== 'ok') {
      this.notice.set('Participants could not be refreshed. Try again.');
      return;
    }
    this.rows.set(result.value.rows);
    this.accessPosition.set(result.value.accessPosition);
    this.canManage.set(result.value.canManage);
    this.canLeave.set(result.value.canLeave);
  }

  async checkStatus(): Promise<void> {
    const commandId = this.commandId();
    const conversationId = this.conversationId();
    if (!commandId || !conversationId || this.checking()) return;
    this.checking.set(true);
    const result = await checkDirectChange(conversationId, commandId, new AbortController().signal);
    this.checking.set(false);
    if (conversationId !== this.conversationId() || !this.readAllowed()) return;
    if (result.kind === 'access_changed') {
      this.accessChanged();
      return;
    }
    if (result.kind !== 'ok') {
      this.state.set('unknown');
      this.notice.set('The result is still unknown. Check this change again.');
      return;
    }
    if (result.value.projection.iam === 'applying'
      || result.value.projection.content === 'applying') {
      this.state.set('applying');
      this.notice.set('Applying participant change…');
      return;
    }
    const wasLeave = this.action() === 'leave';
    this.commandId.set('');
    this.action.set('');
    if (wasLeave) {
      this.accessChanged();
      return;
    }
    this.state.set('ready');
    this.notice.set('Participant change confirmed.');
    await this.read();
  }

  private async read(): Promise<void> {
    const conversationId = this.conversationId();
    if (!conversationId) return;
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    const result = await fetchParticipants(conversationId, request.signal);
    if (request.signal.aborted || conversationId !== this.conversationId()
      || !this.readAllowed()) return;
    if (result.kind === 'access_changed') {
      this.accessChanged();
      return;
    }
    if (result.kind !== 'ok') {
      this.state.set('failed');
      this.notice.set('Participants could not be loaded. Try again.');
      return;
    }
    this.rows.set(result.value.rows);
    this.accessPosition.set(result.value.accessPosition);
    this.canManage.set(result.value.canManage);
    this.canLeave.set(result.value.canLeave);
    this.state.set('ready');
  }

  private async searchEligible(after?: string): Promise<void> {
    const conversationId = this.conversationId();
    if (!conversationId || !this.readAllowed() || !this.canManage()) return;
    this.colleagueSearchRequest?.abort();
    const request = new AbortController();
    this.colleagueSearchRequest = request;
    this.colleagueSearchState.set('loading');
    const result = await searchColleagues(this.query().trim(), request.signal, after);
    if (request.signal.aborted || conversationId !== this.conversationId()
      || !this.readAllowed()) return;
    if (result.kind === 'access_changed') {
      this.accessChanged();
      return;
    }
    if (result.kind !== 'ok') {
      this.colleagueSearchState.set('failed');
      return;
    }
    let colleagues = result.value.rows;
    if (after) colleagues = [...this.eligibleColleagues(), ...result.value.rows];
    this.eligibleColleagues.set(colleagues);
    this.nextColleagueCursor.set(result.value.next);
    this.colleagueSearchState.set('ready');
  }

  private async send(change: Change): Promise<void> {
    const conversationId = this.conversationId();
    if (!conversationId || this.state() !== 'ready') return;
    const commandId = newDirectCommandId('participant');
    this.commandId.set(commandId);
    this.action.set(change.action);
    this.state.set('applying');
    this.notice.set('Applying participant change…');
    const result = await changeParticipant(conversationId, {
      ...change, id: commandId, expectedAccessPosition: this.accessPosition(),
    }, new AbortController().signal);
    if (conversationId !== this.conversationId() || !this.readAllowed()) return;
    if (result.kind === 'access_changed' && change.action === 'add' && result.status === 403) {
      this.stale.set(this.colleagues().find(isColleague.bind(null, change.participantId)));
      this.commandId.set('');
      this.action.set('');
      await this.read();
      if (this.state() === 'ready' && this.readAllowed()) {
        this.notice.set('That colleague is no longer in the company.');
        await this.refreshColleagues();
      }
      return;
    }
    if (result.kind === 'access_changed') {
      this.accessChanged();
      return;
    }
    if (result.kind === 'unavailable' || result.kind === 'access_applying') {
      this.state.set('unknown');
      this.notice.set('The reply was lost. Check the original change status.');
      return;
    }
    if (result.kind !== 'ok') {
      this.commandId.set('');
      this.action.set('');
      this.state.set('ready');
      this.notice.set('Participants changed. Refresh the list before trying again.');
      if (change.action === 'add') await this.refreshColleagues();
      await this.read();
      return;
    }
    await this.checkStatus();
  }
}
