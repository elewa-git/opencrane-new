/** @file Describe the personal choice a member can submit for the current tool server. */
import type { z } from 'zod';
import type { personalToolChoiceSchema } from './tool-permissions.ts';

/** Describe a member’s choice without accepting a member or server id from the body. */
export type PersonalToolChoice = z.infer<typeof personalToolChoiceSchema>;
