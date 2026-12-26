import type { EventEnvelope } from '@opencrane/events-envelope/types';
import type { MemberJoinedData } from '@opencrane/events-people-membership/types';
import type { EventStore } from '@opencrane/event-store/jetstream';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { appendEvent } from '@opencrane/event-store/testing';
import type { memberAuthorisation } from '@opencrane/authz/members';
import type { Query } from '@opencrane/projections/db';

export type TestMember = Pick<MemberJoinedData, 'memberId' | 'role'> &
  Partial<Pick<MemberJoinedData, 'email' | 'displayName'>>;

export interface JoinMembersOptions {
  store: EventStore;
  silo: string;
  auth?: ReturnType<typeof memberAuthorisation>;
  db?: Query;
  project?: (event: EventEnvelope, sequence: number) => Promise<void>;
}

export async function joinMembers(options: JoinMembersOptions, people: TestMember[]) {
  if (options.auth && !options.db) {
    throw new Error('Member authorisation needs a test database');
  }
  const saved: StoredEvent[] = [];
  for (const person of people) {
    const data = { ...person, email: person.email ?? `${person.memberId}@example.test`,
      displayName: person.displayName ?? person.memberId };
    const joined = { silo: options.silo,
      subject: `member-${person.memberId}`, type: 'member.joined', data };
    const row = await appendEvent(options.store, joined);
    if (options.auth && options.db) {
      await options.auth.handler.handle(row.event, options.db);
    }
    if (options.project) {
      await options.project(row.event, row.sequence);
    }
    saved.push(row);
  }
  return saved;
}
