/** @file Check whether the next upload or message must wait for a file receipt. */

interface UploadAvailability {
  pendingMessage: boolean;
  uploading: boolean;
  busy: boolean;
  denied: boolean;
  closed: boolean;
  hasAssistant: boolean;
}

/** Offer an upload only while the assistant can receive a new message. */
export function canStartUpload(status: UploadAvailability): boolean {
  return !status.pendingMessage && !status.uploading && !status.busy
    && !status.denied && !status.closed && status.hasAssistant;
}

/** Distinguish transferring a file from waiting for it to reach the assistant. */
export function uploadWaitReason(uploading: boolean, awaitingDelivery: boolean): string {
  if (uploading) return 'Uploading files…';
  if (awaitingDelivery) return 'Preparing files…';
  return '';
}
