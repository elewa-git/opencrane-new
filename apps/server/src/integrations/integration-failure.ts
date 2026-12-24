import { z } from 'zod';

// A constructed ZodError may not inherit from Error. Both forms identify invalid input.
const failure = z.union([z.instanceof(Error), z.instanceof(z.ZodError), z.undefined()]);

/** Keep recognised errors intact and treat other rejected values as unavailable. */
export const integrationFailureSchema = failure.catch(undefined);
