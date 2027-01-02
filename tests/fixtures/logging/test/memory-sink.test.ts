/** @file Pin which log lines the shared test destination accepts. */
import { assert, it } from 'vitest';

import { memorySink } from '../src/memory-sink.ts';

/** Keep names, order and raw text when a record is split between writes. */
function readWrittenFields()
{
  const sink = memorySink();
  const first = '{"__proto__":{"ok":true},"nested":[null,{"constructor":2}]}';
  const second = '{"msg":"done"}';
  const split = first.indexOf('nested');
  sink.stream.write(first.slice(0, split));
  sink.stream.write(first.slice(split));
  sink.stream.write(`\n\n${second}\n`);

  assert.strictEqual(sink.text(), `${first}\n\n${second}\n`);
  const [fields, message] = sink.lines();
  assert.isDefined(fields);
  const keys = Object.keys(fields);
  assert.deepEqual(keys, ['__proto__', 'nested']);
  const expected = { ['__proto__']: { ok: true }, nested: [null, { constructor: 2 }] };
  assert.deepEqual(fields, expected);
  const finalRecord = { msg: 'done' };
  assert.deepEqual(message, finalRecord);
}

/** Reject a malformed line or any valid JSON value other than an object. */
function rejectInvalidLine(line: string)
{
  const sink = memorySink();
  sink.stream.write(line);
  assert.throws(sink.lines);
}

it('reads complete records across writes and keeps special field names', readWrittenFields);
const invalidLines = ['{', '[]', 'null', '2', '"message"', 'false'];
const invalidExamples = it.each(invalidLines);
invalidExamples('rejects a log line without a JSON object %s', rejectInvalidLine);
