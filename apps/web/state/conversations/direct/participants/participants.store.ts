/** @file Track the people a member can add to or remove from the selected group chat. */

import { signal } from '@angular/core';
import {
  changeParticipant, checkDirectChange, fetchParticipants, searchColleagues,
} from '../requests/chat-api';
import {
  ParticipantEvent, type ParticipantChange,
} from '../updates/direct-update.types';
import { ReadState } from '../../read-state.types';
import type { Colleague } from '../recipients/recipient-picker.types';
import { newDirectCommandId } from '../requests/command-id';
import { ChangeState, DirectResult, firstColleaguePage } from '../requests/chat-api.types';
import {
  MembershipAction, ParticipantState, type MembershipChange, type ParticipantIdentity,
} from './participants.types';

/** Match the participant by member id even if their name changed. */
function isColleague(memberId: string, person: Colleague): boolean
{
  return person.memberId === memberId;
}

/** Compare eligibility by member id without sharing display details. */
function memberIdOf(person: ParticipantIdentity): string
{
  return person.memberId;
}

/** Exclude the removed member while keeping the rest in order. */
function isNotParticipant(
  participantId: string, person: ParticipantIdentity,
): boolean
{
  return person.memberId !== participantId;
}

/** Show only colleagues who have not already joined. */
function isNotPresent(present: Set<string>, person: Colleague): boolean
{
  return !present.has(person.memberId);
}

/** Manage the current participant review, including checks for a lost reply. */
export class DirectChatParticipantsStore
{
  private readonly stateValue = signal<ParticipantState>(ParticipantState.Closed);
  private readonly rowsValue = signal<{ memberId: string; displayName: string | null }[]>([]);
  private readonly queryValue = signal('');
  private readonly eligibleColleaguesValue = signal<Colleague[]>([]);
  private readonly nextColleagueCursorValue = signal<string | null>(firstColleaguePage);
  private readonly colleagueSearchStateValue = signal<ReadState>(ReadState.Idle);
  private readonly noticeValue = signal('');
  private readonly commandIdValue = signal('');
  private readonly actionValue = signal<MembershipAction>(MembershipAction.None);
  private readonly accessPositionValue = signal(0);
  private readonly canManageValue = signal(false);
  private readonly canLeaveValue = signal(false);
  private readonly checkingValue = signal(false);
  private readonly staleValue = signal<Colleague | undefined>(undefined);

  /** Choose between a closed panel, a read and a pending membership change. */
  readonly state = this.stateValue.asReadonly();
  /** Show the people currently in the group conversation. */
  readonly rows = this.rowsValue.asReadonly();
  /** Keep the search text while the participant panel remains open. */
  readonly query = this.queryValue.asReadonly();
  /** Offer colleagues who have yet to join this chat. */
  readonly eligibleColleagues = this.eligibleColleaguesValue.asReadonly();
  /** Continue the current search until the server reports its end. */
  readonly nextColleagueCursor = this.nextColleagueCursorValue.asReadonly();
  /** Distinguish an empty result from a search that needs another check. */
  readonly colleagueSearchState = this.colleagueSearchStateValue.asReadonly();
  /** Explain the last membership result beside the controls. */
  readonly notice = this.noticeValue.asReadonly();
  /** Check an unresolved request using the id sent with it. */
  readonly commandId = this.commandIdValue.asReadonly();
  /** Remember which membership action the member asked to perform. */
  readonly action = this.actionValue.asReadonly();
  /** Submit the change against the membership the member reviewed. */
  readonly accessPosition = this.accessPositionValue.asReadonly();
  /** Offer membership changes only when the latest reply allows them. */
  readonly canManage = this.canManageValue.asReadonly();
  /** Let a participant leave when the current group rules allow it. */
  readonly canLeave = this.canLeaveValue.asReadonly();
  /** Prevent overlapping checks for the same command. */
  readonly checking = this.checkingValue.asReadonly();
  /** Remember the colleague whose eligibility needs checking again. */
  readonly stale = this.staleValue.asReadonly();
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
    accessChanged: () => void)
  {
    this.conversationId = conversationId;
    this.colleagues = colleagues;
    this.readAllowed = readAllowed;
    this.refreshColleagues = refreshColleagues;
    this.accessChanged = accessChanged;
  }

  /** Load current members or offer to check an unresolved change. */
  async open(): Promise<void>
  {
    if (this.commandId()) {
      this.stateValue.set(ParticipantState.Unconfirmed);
      this.noticeValue.set('The result is unknown. Check the original change status.');
      return;
    }
    this.stateValue.set(ParticipantState.Loading);
    this.noticeValue.set('');
    this.staleValue.set(undefined);
    this.queryValue.set('');
    await this.read();
    if (this.state() === ParticipantState.Ready && this.canManage())
      await this.searchEligible();
  }

  /** Stop outstanding reads when the participant panel is dismissed. */
  close(): void
  {
    this.stateValue.set(ParticipantState.Closed);
  }

  /** Forget protected participant details and pending changes before another selection. */
  reset(): void
  {
    this.request?.abort();
    this.colleagueSearchRequest?.abort();
    this.stateValue.set(ParticipantState.Closed);
    this.rowsValue.set([]);
    this.commandIdValue.set('');
    this.actionValue.set(MembershipAction.None);
    this.accessPositionValue.set(0);
    this.canManageValue.set(false);
    this.canLeaveValue.set(false);
    this.checkingValue.set(false);
    this.noticeValue.set('');
    this.queryValue.set('');
    this.eligibleColleaguesValue.set([]);
    this.nextColleagueCursorValue.set(firstColleaguePage);
    this.colleagueSearchStateValue.set(ReadState.Idle);
    this.staleValue.set(undefined);
  }

  /** Exclude people who have already joined this conversation. */
  eligible(): Colleague[]
  {
    const participants = this.rows();
    const memberIds = participants.map(memberIdOf);
    const present = new Set(memberIds);
    const stale = this.stale();
    if (stale)
      present.add(stale.memberId);
    const eligible = this.eligibleColleagues();
    const available = isNotPresent.bind(null, present);
    return eligible.filter(available);
  }

  /** Start a fresh search for someone who could join the conversation. */
  setQuery(query: string): void
  {
    this.queryValue.set(query);
    this.eligibleColleaguesValue.set([]);
    this.nextColleagueCursorValue.set(firstColleaguePage);
    void this.searchEligible();
  }

  /** Use the next cursor only while the search still belongs to this panel. */
  async loadMoreEligible(): Promise<void>
  {
    if (this.colleagueSearchState() === ReadState.Loading || !this.nextColleagueCursor())
      return;
    await this.searchEligible(this.nextColleagueCursor() ?? undefined);
  }

  /** Ask Server to add the selected colleague. */
  async add(memberId: string): Promise<void>
  {
    await this.send({ action: MembershipAction.Add, participantId: memberId });
  }

  /** Ask Server to remove the selected participant. */
  async remove(memberId: string): Promise<void>
  {
    await this.send({ action: MembershipAction.Remove, participantId: memberId });
  }

  /** Request removal of the current member from this conversation. */
  async leave(): Promise<void>
  {
    await this.send({ action: MembershipAction.Leave });
  }

  /** Keep the participant drawer aligned with the live changes accepted by the conversation. */
  applyEvent(change: ParticipantChange): void
  {
    const participantId = change.participantId;
    // Stop an older participant read from undoing a change that just arrived live.
    this.request?.abort();
    const participants = this.rows();
    if (change.type === ParticipantEvent.Removed) {
      const keep = isNotParticipant.bind(null, participantId);
      const remaining = participants.filter(keep);
      this.rowsValue.set(remaining);
      return;
    }
    if (participants.some(isColleague.bind(null, participantId)))
      return;
    const known = this.colleagues();
    const matches = isColleague.bind(null, participantId);
    const colleague = known.find(matches);
    this.rowsValue.set([...participants, {
      memberId: participantId,
      displayName: colleague?.displayName ?? null,
    }]);
  }

  /** Refresh an open participant list without losing an outstanding change. */
  async refreshCurrent(): Promise<void>
  {
    const conversationId = this.conversationId();
    if (!conversationId || this.state() === ParticipantState.Closed || !this.readAllowed())
      return;
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    const result = await fetchParticipants(conversationId, request.signal);
    if (request.signal.aborted || conversationId !== this.conversationId()
      || !this.readAllowed())
      return;
    if (result.kind === DirectResult.AccessChanged) {
      this.accessChanged();
      return;
    }
    if (result.kind !== DirectResult.Ok) {
      this.noticeValue.set('Participants could not be refreshed. Try again.');
      return;
    }
    this.rowsValue.set(result.value.rows);
    this.accessPositionValue.set(result.value.accessPosition);
    this.canManageValue.set(result.value.canManage);
    this.canLeaveValue.set(result.value.canLeave);
  }

  /** Check the original participant change after a lost or delayed reply. */
  async checkStatus(): Promise<void>
  {
    const commandId = this.commandId();
    const conversationId = this.conversationId();
    if (!commandId || !conversationId || this.checking())
      return;
    this.checkingValue.set(true);
    const result = await checkDirectChange(conversationId, commandId, new AbortController().signal);
    this.checkingValue.set(false);
    if (conversationId !== this.conversationId() || !this.readAllowed())
      return;
    if (result.kind === DirectResult.AccessChanged) {
      this.accessChanged();
      return;
    }
    if (result.kind !== DirectResult.Ok) {
      this.stateValue.set(ParticipantState.Unconfirmed);
      this.noticeValue.set('The result is still unknown. Check this change again.');
      return;
    }
    if (result.value.projection.iam === ChangeState.Applying
      || result.value.projection.content === ParticipantState.Applying) {
      this.stateValue.set(ParticipantState.Applying);
      this.noticeValue.set('Applying participant change…');
      return;
    }
    const wasLeave = this.action() === MembershipAction.Leave;
    this.commandIdValue.set('');
    this.actionValue.set(MembershipAction.None);
    if (wasLeave) {
      this.accessChanged();
      return;
    }
    this.stateValue.set(ParticipantState.Ready);
    this.noticeValue.set('Participant change confirmed.');
    await this.read();
  }

  /** Accept only a current participant list and its access position. */
  private async read(): Promise<void>
  {
    const conversationId = this.conversationId();
    if (!conversationId)
      return;
    this.request?.abort();
    const request = new AbortController();
    this.request = request;
    const result = await fetchParticipants(conversationId, request.signal);
    if (request.signal.aborted || conversationId !== this.conversationId()
      || !this.readAllowed())
      return;
    if (result.kind === DirectResult.AccessChanged) {
      this.accessChanged();
      return;
    }
    if (result.kind !== DirectResult.Ok) {
      this.stateValue.set(ParticipantState.Failed);
      this.noticeValue.set('Participants could not be loaded. Try again.');
      return;
    }
    this.rowsValue.set(result.value.rows);
    this.accessPositionValue.set(result.value.accessPosition);
    this.canManageValue.set(result.value.canManage);
    this.canLeaveValue.set(result.value.canLeave);
    this.stateValue.set(ParticipantState.Ready);
  }

  /** Ignore a late result after the search has changed or the panel has closed. */
  private async searchEligible(after?: string): Promise<void>
  {
    const conversationId = this.conversationId();
    if (!conversationId || !this.readAllowed() || !this.canManage())
      return;
    this.colleagueSearchRequest?.abort();
    const request = new AbortController();
    this.colleagueSearchRequest = request;
    this.colleagueSearchStateValue.set(ReadState.Loading);
    const query = this.query();
    const result = await searchColleagues(query.trim(), request.signal, after);
    if (request.signal.aborted || conversationId !== this.conversationId()
      || !this.readAllowed())
      return;
    if (result.kind === DirectResult.AccessChanged) {
      this.accessChanged();
      return;
    }
    if (result.kind !== DirectResult.Ok) {
      this.colleagueSearchStateValue.set(ReadState.Failed);
      return;
    }
    let colleagues = result.value.rows;
    if (after)
      colleagues = [...this.eligibleColleagues(), ...result.value.rows];
    this.eligibleColleaguesValue.set(colleagues);
    this.nextColleagueCursorValue.set(result.value.next);
    this.colleagueSearchStateValue.set(ReadState.Ready);
  }

  /** Submit one change against the reviewed membership position. */
  private async send(change: MembershipChange): Promise<void>
  {
    const conversationId = this.conversationId();
    if (!conversationId || this.state() !== ParticipantState.Ready)
      return;
    const commandId = newDirectCommandId('participant');
    this.commandIdValue.set(commandId);
    this.actionValue.set(change.action);
    this.stateValue.set(ParticipantState.Applying);
    this.noticeValue.set('Applying participant change…');
    const result = await changeParticipant(conversationId, {
      ...change, id: commandId, expectedAccessPosition: this.accessPosition(),
    }, new AbortController().signal);
    if (conversationId !== this.conversationId() || !this.readAllowed())
      return;
    if (result.kind === DirectResult.AccessChanged && change.action === MembershipAction.Add && result.status === 403) {
      const known = this.colleagues();
      const matches = isColleague.bind(null, change.participantId);
      this.staleValue.set(known.find(matches));
      this.commandIdValue.set('');
      this.actionValue.set(MembershipAction.None);
      await this.read();
      if (this.state() === ParticipantState.Ready && this.readAllowed()) {
        this.noticeValue.set('That colleague is no longer in the company.');
        await this.refreshColleagues();
      }
      return;
    }
    if (result.kind === DirectResult.AccessChanged) {
      this.accessChanged();
      return;
    }
    if (result.kind === DirectResult.Unavailable || result.kind === DirectResult.Applying) {
      this.stateValue.set(ParticipantState.Unconfirmed);
      this.noticeValue.set('The reply was lost. Check the original change status.');
      return;
    }
    if (result.kind !== DirectResult.Ok) {
      this.commandIdValue.set('');
      this.actionValue.set(MembershipAction.None);
      this.stateValue.set(ParticipantState.Ready);
      this.noticeValue.set('Participants changed. Refresh the list before trying again.');
      if (change.action === MembershipAction.Add)
        await this.refreshColleagues();
      await this.read();
      return;
    }
    await this.checkStatus();
  }
}
