/** @file Share the installation form choices and progress labels between stores and templates. */
import { hostedAdmissionSchema, sharedStateKindSchema } from '@opencrane/protocol';
import { mcpDiscoveryStatusSchema } from '@opencrane/protocol-tools-installation';

/** Choose how the admin supplies the server to register. */
export const InstallSource = {
  /** Enter the address of a running server. */
  Remote: 'remote',
  /** Choose a listed address before reviewing the remote form. */
  Catalogue: 'catalogue',
  /** Submit an exact image for checks before hosting it. */
  Hosted: 'hosted',
} as const;

/** Limit the installation page to its three supported sources. */
export type InstallSource = typeof InstallSource[keyof typeof InstallSource];

const discovery = mcpDiscoveryStatusSchema.shape.state.enum;
const presentation = sharedStateKindSchema.enum;

/** Keep the page state consistent with the status display and checked discovery replies. */
export const InstallPhase = {
  /** The admin can change the draft before submission. */
  Draft: presentation.draft,
  /** Registration or discovery is under way. */
  Checking: discovery.checking,
  /** The reply was lost and the original request must be checked. */
  Uncertain: presentation.unknown,
  /** Let the admin inspect the tools before allowing calls. */
  Review: discovery.needs_input,
  /** Discovery failed and the admin can inspect the reason. */
  Failed: discovery.failed,
  /** Stop showing details after the admin loses access. */
  AccessLost: 'access',
  /** Let the admin correct a refused address. */
  Refused: 'refused',
  /** The package is waiting for checks on the submitted image. */
  Queued: 'queued',
} as const;

/** Only a hosted package can wait for image checks. */
export type RemotePhase = Exclude<
  typeof InstallPhase[keyof typeof InstallPhase], typeof InstallPhase.Queued
>;

/** A package waits for checks separately from the remote tool review. */
export type HostedPhase = typeof InstallPhase.Draft | typeof InstallPhase.Checking
  | typeof InstallPhase.Uncertain | typeof InstallPhase.Queued | typeof InstallPhase.AccessLost;

const platforms = hostedAdmissionSchema.shape.platform.enum;

/** Name the platform the admin must select for the exact package. */
export const PackagePlatform = {
  /** Use the Linux image for a 64-bit Intel or AMD machine. */
  Amd64: platforms['linux/amd64'],
  /** Use the Linux image for a 64-bit Arm machine. */
  Arm64: platforms['linux/arm64'],
} as const;

/** Only offer platforms supported by hosted image checks. */
export type PackagePlatform = typeof PackagePlatform[keyof typeof PackagePlatform];

/** Compare a package check with the states defined by the admission reply. */
export const AdmissionStatus = hostedAdmissionSchema.shape.status.enum;

/** Submit one registration or check its progress through the organisation API. */
export const registrationsUrl = '/api/org/integrations';

/** Explain why the page discards its draft and private results after an access refusal. */
export const noAdminAccess = 'You no longer have permission. Ask an Owner or Admin.';
