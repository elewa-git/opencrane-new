/** @file Check the name of a saved credential when accepting or replaying a connection event. */
import { z } from 'zod';

/** Require the secret store prefix and a non-empty identifier in the saved reference. */
export const secretRefSchema = z
  .string()
  .regex(
    /^secret:[A-Za-z0-9_-]+$/,
    'secretRef must be an opaque reference, e.g. "secret:<id>", never the credential value itself',
  );
