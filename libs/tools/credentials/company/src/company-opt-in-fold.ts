/** @file Decide whether the saved company account choice applies to this installation. */
import { sha256HexOfJson as digest } from '@opencrane/events-digest';
import { recordIdSchema } from '@opencrane/events-fields/ids';
import { z } from 'zod';
import type { StoredEvent } from '@opencrane/event-store/contract';
import { companyOptInSetDataSchema } from '@opencrane/events-connections/profiles';
import type { EventEnvelope } from '@opencrane/events-envelope/types';

const id = recordIdSchema;
/** One administrator decision to allow or stop a shared company account for a server. */
type Choice = z.infer<typeof companyOptInSetDataSchema>;
type Installation = Pick<Choice, 'serverId' | 'connectionId' | 'registrationRevision'> & {
  silo: string;
};
/** Give all choices for this server one event stream. */
function subjectFor(serverId: string) {
  return `connection-company-${serverId}`;
}
/** Accept a recorded choice only from the named member on the expected stream. */
function validIdentity(event: EventEnvelope, choice: Choice) {
  return event.type === 'connection.company_opt_in_set' &&
    event.subject === subjectFor(choice.serverId) && event.source === 'opencrane-server' &&
    event.principal?.kind === 'human' && event.principal.id === choice.changedBy &&
    id.safeParse(event.commandId).success &&
    event.id === digest([event.silo, event.subject, event.commandId]);
}

/** Rebuild the choice for the current installation without starting any work. */
export function foldCompanyOptIn(rows: StoredEvent[], installation: Installation) {
  let sequence = 0;
  let enabled = false;
  const seen = new Set<string>();
  for (const row of rows) {
    if (row.sequence <= sequence) {
      continue;
    }
    const parsed = companyOptInSetDataSchema.safeParse(row.event.data);
    enabled = parsed.success && validIdentity(row.event, parsed.data) &&
      row.event.silo === installation.silo && parsed.data.serverId === installation.serverId &&
      parsed.data.connectionId === installation.connectionId &&
      parsed.data.registrationRevision === installation.registrationRevision &&
      parsed.data.expectedSequence === sequence && !seen.has(row.event.id) && parsed.data.enabled;
    seen.add(row.event.id);
    sequence = row.sequence;
  }
  return { enabled, sequence };
}

export { type Choice, subjectFor, validIdentity };
