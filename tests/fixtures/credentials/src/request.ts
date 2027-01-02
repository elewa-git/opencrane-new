/** @file Decode the raw HTTP bodies sent to local credential and provider services. */

/** Reject any chunk that has already been converted to text before buffering the bytes. */
export async function requestBody(request: AsyncIterable<Buffer>)
{
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    if (!Buffer.isBuffer(chunk))
      throw new Error('Fixture request invalid');
    chunks.push(chunk);
  }
  const body = Buffer.concat(chunks);
  return body.toString();
}
