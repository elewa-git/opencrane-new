/** @file Order the authorised chat rows and signal when a bounded scan left a gap. */

/** Stop pagination when the reader cannot verify a complete page. */
export class ConversationListIncomplete extends Error
{
}

/** Sort newest positions first and use the second position to break ties. */
export function newestListMatch(left: { position: [number, number] },
  right: { position: [number, number] })
{
  if (left.position[0] !== right.position[0])
    return right.position[0] - left.position[0];
  return right.position[1] - left.position[1];
}
