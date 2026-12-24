/** @file Identify a report refusal that reconnecting cannot fix. */
// Permanent refusals need operator attention; reconnecting cannot repair them.
/** Tell the bridge to refuse this report instead of retrying the same data. */
export class ReportRejected extends Error
{
}
