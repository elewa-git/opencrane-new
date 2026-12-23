import { expect, it } from 'vitest';

import { fileUrl } from './file-url';

/** Keep query syntax in an uploaded name separate from the server's preview option. */
function _encodeFileLocation(): void
{
  const conversation = 'id/one?b=2';
  const path = 'uploads/notes & plan#1.pdf?preview=true';
  const base = '/api/conversations/id%2Fone%3Fb%3D2/files/view';
  const expected = base + '?path=uploads%2Fnotes%20%26%20plan%231.pdf%3Fpreview%3Dtrue';
  expect(fileUrl(conversation, path)).toBe(expected);
  expect(fileUrl(conversation, path, true)).toBe(expected + '&preview=true');
}

it('encodes the conversation and the file before adding preview mode', _encodeFileLocation);
