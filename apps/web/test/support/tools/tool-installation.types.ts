import type { z } from 'zod';
import type { hostedAdmissionSchema } from '@opencrane/protocol/integrations';
import type {
  hostedChangeReplySchema, hostedRegistrationReplySchema, mcpDiscoveryStatusSchema,
  remoteRegistrationReplySchema,
} from '@opencrane/protocol-tools-installation';

/** A registration may return the server id with the reference when a package is submitted. */
type HostedRegistration = z.input<typeof hostedRegistrationReplySchema> & { status?: 'appended' };

/** The add screen can discover a remote server or switch to a package installation. */
export type RegistrationReply =
  | z.input<typeof mcpDiscoveryStatusSchema>
  | z.input<typeof remoteRegistrationReplySchema>
  | HostedRegistration;

/** The server may queue a check before any verdicts are available. */
export type AdmissionReply = z.input<typeof hostedAdmissionSchema>;

/** Preserve the individual verdicts when a test changes just one of the four checks. */
export type ImageChecks = NonNullable<AdmissionReply['checks']>;

/** Failed checks supply their own reasons in the refusal examples. */
export type FixtureVerdict = Exclude<ImageChecks['signature']['verdict'], 'fail'>;

/** A completed check supplies a report even when its scanner was unavailable. */
export type DatedVerdict = Exclude<FixtureVerdict, 'not_run'>;

/** Follow one package submission from its change reference to the latest checked attempt. */
export type HostedReply =
  | HostedRegistration
  | z.input<typeof hostedChangeReplySchema>
  | AdmissionReply;
