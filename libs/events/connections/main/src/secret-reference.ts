/** @file Check the name of a saved credential when accepting or replaying a connection event. */
import { z } from 'zod';

const reference = z.string();
const secretName = /^secret:[A-Za-z0-9_-]+$/;
const invalidReference =
  'secretRef must be an opaque reference, e.g. "secret:<id>", never the credential value itself';

/** Require the secret store prefix and a non-empty identifier in the saved reference. */
export const secretRefSchema = reference.regex(secretName, invalidReference);
