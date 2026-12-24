/** @file Keep saved file paths and their preview formats in step. */

/** Keep active content off the local blob URL used for PDFs and raster images. */
export const previewMedia = {
  /** Load SVG as an image from the original file address. */
  Svg: 'image/svg+xml',
  /** Use the PDF viewer or the extracted text from a saved upload. */
  Pdf: 'application/pdf',
  /** Keep HTML outside the preview dialog. */
  Html: 'text/html',
} as const;
