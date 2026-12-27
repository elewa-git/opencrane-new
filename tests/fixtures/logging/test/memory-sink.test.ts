/** @file Pin which log lines the shared test destination accepts. */
import { expect, it } from 'vitest';
import { memorySink } from '../src/memory-sink.ts';

function readWrittenFields()
{
  const sink = memorySink();
  const first = '{"__proto__":{"ok":true},"nested":[null,{"constructor":2}]}';
  const second = '{"msg":"done"}';
  sink.stream.write(first);
  sink.stream.write(`\n\n${second}\n`);

  expect(sink.text()).toBe(`${first}\n\n${second}\n`);
  const [fields, message] = sink.lines();
  expect(JSON.stringify(fields)).toBe(first);
  expect(message).toEqual({ msg: 'done' });
}

function rejectInvalidLine(line: string)
{
  const sink = memorySink();
  sink.stream.write(line);
  expect(sink.lines).toThrow();
}

it('reads complete records across writes and keeps special field names', readWrittenFields);
const invalidLines = ['{', '[]', 'null', '2', '"message"', 'false'];
it.each(invalidLines)('rejects a log line without a JSON object %s', rejectInvalidLine);
