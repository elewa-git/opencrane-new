/** @file Build protected file links without mixing a saved path with query options. */

/** Keep the conversation and file path separate from the preview option. */
export function fileUrl(conversationId: string, path: string, preview = false): string
{
  // Show only uploaded files and screenshots this person can read.
  const conversation = encodeURIComponent(conversationId);
  const encodedPath = encodeURIComponent(path);
  const previewQuery = preview ? '&preview=true' : '';
  return `/api/conversations/${conversation}/files/view?path=${encodedPath}${previewQuery}`;
}
