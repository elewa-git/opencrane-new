/** @file Require unambiguous JetStream operations before adding Server shutdown test faults. */

const closeExpression = /\bclose: \(\) => connection\.close\(\)/gu;
const appendSignature = /\basync append\(command: AppendCommand\): Promise<AppendResult>\s*\{/gu;

/** Stop the test if a source edit removed or duplicated the operation it needs to observe. */
function uniqueTarget(source: string, pattern: RegExp, operation: string)
{
  const [match, ...others] = source.match(pattern) ?? [];
  if (!match || others.length > 0)
    throw new Error('NATS fault hook requires exactly one ' + operation + ' target');
  return match;
}

/** Keep the matched text, including the whitespace before the opening brace. */
export function natsHookTargets(source: string)
{
  const close = uniqueTarget(source, closeExpression, 'close');
  const append = uniqueTarget(source, appendSignature, 'append');
  return { close, append };
}
