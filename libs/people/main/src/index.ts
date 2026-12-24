/** @file Expose membership, admission and access checks shared by the services. */
export {
  deriveAdmission,
  readActiveIdentity,
  sameAccount,
  type MemberAccount,
} from './membership/admission.ts';
export { idSchema, MemberRefusal } from './membership/guard.ts';
export { readMembershipProgress } from './membership/membership-progress.ts';
export { recordMemberRefusal, refusalDigest, refusalHistory } from './membership/refusals.ts';
export { seedOwnership, seedDevelopmentOwnership, ownershipSeedHandler,
  ownershipSubject, ownershipState, currentMembership, currentAdmission,
  currentOwnershipMembership } from './membership/ownership/ownership.ts';
export { payingGroupAuthority, groupMembership, PayingGroupRefused, AuthorityApplying } from './membership/paying-group.ts';
export { MemberAccessRefused } from './effective-access/member-authority.ts';
export { ownershipConfirmationHandler } from './membership/ownership/ownership-confirmation.ts';
export { activeMember, readActiveMember, GroupConflict, GroupRefused } from './membership/groups/groups.ts';
export type { GroupOptions, ParticipationOptions } from './membership/groups/options.ts';
