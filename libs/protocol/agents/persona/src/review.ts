/** @file Decide whether the selected draft still belongs to the current survey. */

import type { PersonaDetail, PersonaProgress } from './persona.types.ts';

/** Only offer approval for the current ID, revision number and survey generation. */
function matchesCurrentRevision(
  detail: PersonaDetail,
  revisionId: string,
  progress: PersonaProgress,
): boolean
{
  if (!detail.current)
    return false;
  if (detail.revision !== progress.currentRevision)
    return false;
  if (detail.revisionId !== revisionId)
    return false;
  return detail.generation === progress.survey.generation;
}

export { matchesCurrentRevision };
