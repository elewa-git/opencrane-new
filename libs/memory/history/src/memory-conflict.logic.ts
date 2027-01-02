/** @file Report that a fact changed after the caller last read it. */

/** Refuse a cursor or command whose original facts have changed. */
export class MemoryConflict extends Error
{
}
