/** @file Track the people a member can add to or remove from the selected group chat. */

import { signal } from '@angular/core';
import { chatParticipantCommandSchema } from '@opencrane/protocol';
import { z } from 'zod';
import {
  changeParticipant, checkDirectChange, fetchParticipants, searchColleagues,
} from '../requests/chat-api';
import {
  ParticipantEvent, type ParticipantChange,
} from '../../direct-update.types';
import { ReadState } from '../../read-state.types';
import type { Colleague } from '../../recipient-picker.types';
import { newDirectCommandId } from '../requests/command-id';

type State = 'closed' | 'loading' | 'ready' | 'applying' | 'unknown' | 'failed';
type Action = z.infer<typeof chatParticipantCommandSchema>['action'];
type Change = { action: 'add' | 'remove'; participantId: string } | { action: 'leave' };

/** Match the participant by member id even if their name changed. */
function isColleague(memberId: string, person: Colleague): boolean {
  return person.memberId === memberId;
}

/** Compare eligibility by member id without sharing display details. */
function memberIdOf(person: { memberId: string }): string {
  return person.memberId;
}

/** Exclude the removed member while keeping the rest in order. */
function isNotParticipant(
  participantId: string, person: { memberId: string },
): boolean {
  return person.memberId !== participantId;
}

/** Show only colleagues who have not already joined. */
function isNotPresent(present: Set<string>, person: Colleague): boolean {
  return !present.has(person.memberId);
}

/** Manage the current participant review, including checks for a lost reply. */
export class DirectChatParticipants {
  /** Choose between a closed panel, a read and a pending membership change. */
  readonly state = signal<State>('closed');
  /** Show the people currently in the group conversation. */
  readonly rows = signal<{ memberId: string; displayName: string | null }[]>([]);
  /** Keep the search text while the participant panel remains open. */
  readonly query = signal('');
  /** Offer colleagues who have yet to join this chat. */
  readonly eligibleColleagues = signal<Colleague[]>([]);
  /** Continue the current search until the server reports its end. */
  readonly nextColleagueCursor = signal<string | null>('');
  /** Distinguish an empty result from a search that needs another check. */
  readonly colleagueSearchState = signal<ReadState>(ReadState.Idle);
  /** Explain the last membership result beside the controls. */
  readonly notice = signal('');
  /** Check an unresolved request using the id sent with it. */
  readonly commandId = signal('');
  /** Remember which membership action the member asked to perform. */
  readonly action = signal<Action | ''>('');
  /** Submit the change against the membership the member reviewed. */
  readonly accessPosition = signal(0);
  /** Offer membership changes only when the latest reply allows them. */
  readonly canManage = signal(false);
  /** Let a participant leave when the current group rules allow it. */
  readonly canLeave = signal(false);
  /** Prevent overlapping checks for the same command. */
  readonly checking = signal(false);
  /** Remember the colleague whose eligibility needs checking again. */
  readonly stale = signal<Colleague | undefined>(undefined);
  private request: AbortController | undefined;
  private colleagueSearchRequest: AbortController | undefined;
  private readonly conversationId: () => string;
  private readonly colleagues: () => Colleague[];
  private readonly readAllowed: () => boolean;
  private readonly refreshColleagues: () => Promise<void>;
  private readonly accessChanged: () => void;

  /** Read the selected group and notify the screen of a lost permission. */
  constructor(conversationId: () => string, colleagues: () => Colleague[],
    readAllowed: () => boolean, refreshColleagues: () => Promise<void>,
    accessChanged: () => void) {
    this.conversationId = conversationId;
    this.colleagues = colleagues;
    this.readAllowed = readAllowed;
    this.refreshColleagues = refreshColleagues;
    this.accessChanged = accessChanged;
  }

  /** Load current members or offer to check an unresolved change. */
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

  /** Stop outstanding reads when the participant panel is dismissed. */
  close(): void {
    this.state.set('closed');
  }

  /** Forget protected participant details and pending changes before another selection. */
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
    this.colleagueSearchState.set(ReadState.Idle);
    this.stale.set(undefined);
  }

  /** Exclude people who have already joined this conversation. */
  eligible(): Colleague[] {
    const memberIds = this.rows().map(memberIdOf);
    const present = new Set(memberIds);
    const stale = this.stale();
    if (stale) present.add(stale.memberId);
    return this.eligibleColleagues().filter(isNotPresent.bind(null, present));
  }

  /** Start a fresh search for someone who could join the conversation. */
  setQuery(query: string): void {
    this.query.set(query);
    this.eligibleColleagues.set([]);
    this.nextColleagueCursor.set('');
    void this.searchEligible();
  }

  /** Use the next cursor only while the search still belongs to this panel. */
  async loadMoreEligible(): Promise<void> {
    if (this.colleagueSearchState() === ReadState.Loading || !this.nextColleagueCursor()) return;
    await this.searchEligible(this.nextColleagueCursor() ?? undefined);
  }

  /** Ask Server to add the selected colleague. */
  async add(memberId: string): Promise<void> {
    await this.send({ action: 'add', participantId: memberId });
  }

  /** Ask Server to remove the selected participant. */
  async remove(memberId: string): Promise<void> {
    await this.send({ action: 'remove', participantId: memberId });
  }

  /** Request removal of the current member from this conversation. */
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

  /** Refresh an open participant list without losing an outstanding change. */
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

  /** Check the original participant change after a lost or delayed reply. */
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

  /** Accept only a current participant list and its access position. */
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

  /** Ignore a late result after the search has changed or the panel has closed. */
  private async searchEligible(after?: string): Promise<void> {
    const conversationId = this.conversationId();
    if (!conversationId || !this.readAllowed() || !this.canManage()) return;
    this.colleagueSearchRequest?.abort();
    const request = new AbortController();
    this.colleagueSearchRequest = request;
    this.colleagueSearchState.set(ReadState.Loading);
    const result = await searchColleagues(this.query().trim(), request.signal, after);
    if (request.signal.aborted || conversationId !== this.conversationId()
      || !this.readAllowed()) return;
    if (result.kind === 'access_changed') {
      this.accessChanged();
      return;
    }
    if (result.kind !== 'ok') {
      this.colleagueSearchState.set(ReadState.Failed);
      return;
    }
    let colleagues = result.value.rows;
    if (after) colleagues = [...this.eligibleColleagues(), ...result.value.rows];
    this.eligibleColleagues.set(colleagues);
    this.nextColleagueCursor.set(result.value.next);
    this.colleagueSearchState.set(ReadState.Ready);
  }

  /** Submit one change against the reviewed membership position. */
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
