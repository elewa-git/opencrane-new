/** Keep the original rejection even if Angular could not start its error handler. */
export function _ReportStartupError(reason: unknown): void
{
  console.error(reason);
}
