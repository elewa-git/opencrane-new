/** @file Capture complete service logs so tests can inspect the output for leaks. */
import type { LogDestination } from '../src/logger.types.ts';
import type { LogFields } from '@opencrane/observability-redaction/types';
import { parseLogLine } from './record.ts';

/** Keep Pino's exact output and expose the same records as checked log fields. */
export function memorySink()
{
  const chunks: string[] = [];

  /** Capture bytes in write order, even if a record spans several writes. */
  function write(chunk: string): void
  {
    chunks.push(chunk);
  }

  /** Keep the original bytes available for checks that secrets never reach the stream. */
  function text(): string
  {
    return chunks.join('');
  }

  /** Read each complete record for assertions on the fields that reached the stream. */
  function lines(): LogFields[]
  {
    const records: LogFields[] = [];
    for (const line of text().split('\n'))
    {
      if (line.length > 0)
        records.push(parseLogLine(line));
    }
    return records;
  }

  const stream: LogDestination = { write };
  return { stream, text, lines };
}
