/** @file Report a reviewed answer that can no longer be shared as it stands. */

/** Tell the route that the signed review cannot be used for this publication. */
export class PublicationConflict extends Error
{
}
