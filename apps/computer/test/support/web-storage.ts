import { randomUUID } from 'node:crypto';
import { watch } from 'node:fs';
import { mkdir, readFile, readdir, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { webRequests } from '../../src/web-requests.ts';

const directory = '/exchange';
await mkdir(`${directory}/requests`);
await mkdir(`${directory}/responses`);
const content = Buffer.alloc(4 * 1024 * 1024, 'a');
const bytes = content.toString('base64');
function page() {
  return Promise.resolve({ status: 200, contentType: 'application/octet-stream', bytes });
}
async function request() {
  const name = `${randomUUID()}.json`;
  const responsePath = `${directory}/responses/${name}`;
  const ready = Promise.withResolvers<void>();
  const listener = watch(`${directory}/responses`, changed);
  function changed(_event: string, filename: string | null) {
    if (filename === name) {
      ready.resolve();
    }
  }
  function timedOut() {
    ready.reject(new Error('No reply after a storage failure'));
  }
  const timer = setTimeout(timedOut, 3000);
  try {
    const input = { conversation: 'conversation', url: 'https://example.com/' };
    const requestPath = `${directory}/requests/${name}`;
    const temporaryPath = `${requestPath}.tmp`;
    // Publish complete files, as the shell does, before the bridge watches them.
    await writeFile(temporaryPath, JSON.stringify(input));
    await rename(temporaryPath, requestPath);
    await ready.promise;
    const text = await readFile(responsePath, 'utf8');
    const response: unknown = JSON.parse(text);
    return { name, response };
  } finally {
    clearTimeout(timer);
    listener.close();
  }
}
async function storedBytes() {
  let total = 0;
  const names = await readdir(`${directory}/responses`);
  for (const name of names) {
    const details = await stat(`${directory}/responses/${name}`);
    total += details.size;
  }
  return total;
}
const service = webRequests(directory, page);
try {
  if (process.argv[2] === 'parallel') {
    const pending = [];
    for (let index = 0; index < 4; index++) {
      pending.push(request());
    }
    const replies = await Promise.all(pending);
    const total = await storedBytes();
    console.log(JSON.stringify({ replies, total }));
  } else if (process.argv[2] === 'full') {
    await writeFile(`${directory}/filler`, Buffer.alloc(7 * 1024 * 1024));
    const refused = await request();
    const files = await readdir(`${directory}/responses`);
    await unlink(`${directory}/filler`);
    const recovered = await request();
    console.log(JSON.stringify({ refused: refused.response, files, recovered: recovered.response }));
  } else {
    const first = await request();
    const second = await request();
    const total = await storedBytes();
    await unlink(`${directory}/responses/${first.name}`);
    await unlink(`${directory}/responses/${second.name}`);
    const recovered = await request();
    console.log(JSON.stringify({ first: first.response, second: second.response,
      total, recovered: recovered.response }));
  }
} finally {
  service.close();
}
