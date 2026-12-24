/** @file Describe the saved worker result and the current decision shown to an administrator. */
import type { z } from 'zod';

import type { hostedImageCheckedSchema } from '@opencrane/events/hosted-image';
import type { hostedAdmissionSchema } from '@opencrane/protocol/integrations';

/** Describe a checked result before deciding whether it still applies. */
type Result = z.infer<typeof hostedImageCheckedSchema>;
/** Describe the current outcome for the registered tool. */
type Admission = z.infer<typeof hostedAdmissionSchema>;

export type { Result, Admission };
