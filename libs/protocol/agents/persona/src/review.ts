/** @file Decide whether the selected draft still belongs to the current survey. */

import type { PersonaDetail, PersonaProgress } from './persona.types.ts';

/** Only offer approval for the current ID, revision number and survey generation. */
function matchesCurrentRevision(detail: PersonaDetail, revisionId: string, progress: PersonaProgress): boolean {
  return detail.current && detail.revision === progress.currentRevision &&
    detail.revisionId === revisionId && detail.generation === progress.survey.generation;
}

export { matchesCurrentRevision };
