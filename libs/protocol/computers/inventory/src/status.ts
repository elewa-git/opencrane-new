/** @file Name the computer states shown to administrators and people choosing an assistant. */

/** Keep these public names independent of the chat's recovery indicators. */
export const ComputerStatus = {
  /** Wait while the service assigns a computer to the assistant. */
  claiming: 'claiming',
  /** Wait for a computer that is starting or resuming. */
  starting: 'starting',
  /** The computer has reported that it is ready for work. */
  ready: 'ready',
  /** The computer is paused and must resume before it can take work. */
  suspended: 'suspended',
  /** The service has lost the computer and may need to replace it. */
  lost: 'lost',
  /** A retired computer cannot take a new session. */
  retired: 'retired',
} as const;
