import { TestBed } from '@angular/core/testing';
import { z } from 'zod';
import { hostedAdmissionSchema } from '@opencrane/protocol/integrations';
import { fixtureElement } from '../../../../../../test/support/fixture-element';
import type { AdmissionReply, HostedReply, ImageChecks, FixtureVerdict, DatedVerdict }
  from '../../../../../../test/support/tools/tool-installation.types';
import { HostedInstallComponent } from './hosted-install.component';

const digest = 'a'.repeat(64);
const locator = `registry.example.com/team/clock@sha256:${digest}`;
const date = new Date(Date.now() - 60_000).toISOString();
const expiry = new Date(Date.now() + 3_600_000).toISOString();
const dateLabel = new Date(date).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

/** Keep the original server reply, even when testing an invalid reason code. */
function reply(status: number, body?: HostedReply): Response
{
  return new Response(JSON.stringify(body ?? {}), { status });
}

/** Give completed checks their original report and expiry date. */
function check(verdict: DatedVerdict)
{
  return { verdict, checkedAt: date, expiresAt: expiry, engineVersion: 'fixture',
    reportDigest: digest };
}

/** Include the scanner's database only for vulnerability and malware checks. */
function scan(verdict: DatedVerdict)
{
  return { ...check(verdict), databaseDigest: digest, databaseUpdatedAt: date };
}

/** Leave dates and reports out for checks that have not run. */
function imageChecks(verdict: FixtureVerdict): ImageChecks
{
  if (verdict === 'not_run')
    return { signature: { verdict }, licence: { verdict },
      vulnerability: { verdict }, malware: { verdict } };
  return { signature: check(verdict), licence: check(verdict),
    vulnerability: scan(verdict), malware: scan(verdict) };
}

/** Keep each status bound to the same image and attempt throughout a test. */
function admission(
  verdict: FixtureVerdict, status: AdmissionReply['status'] = 'checking',
)
{
  return { serverId: 'server-1', attemptId: 1, imageDigest: digest,
    platform: 'linux/amd64', queuedAt: date, status,
    checks: imageChecks(verdict) } satisfies AdmissionReply;
}

/** Open the form before dispatching events against its inputs. */
function screen()
{
  const fixture = TestBed.createComponent(HostedInstallComponent);
  fixture.detectChanges();
  return fixtureElement(fixture);
}

const registrationBodySchema = z.strictObject({
  kind: z.literal('hosted'), locator: z.string(), platform: hostedAdmissionSchema.shape.platform,
  upstream: z.strictObject({ host: z.string(), port: z.int() }), commandId: z.uuid(),
});

/** Require the submitted image, platform and upstream before checking the saved reference. */
function registrationBody(options: RequestInit | undefined)
{
  if (!options || typeof options.body !== 'string') {
    throw new Error('Expected a JSON registration body');
  }
  return registrationBodySchema.parse(JSON.parse(options.body));
}

function fill(root: HTMLElement, field: string, value: string) {
  const input = root.querySelector<HTMLInputElement | HTMLSelectElement>(`#${field}`);
  if (!input) throw new Error(`Missing ${field}`);
  input.value = value;
  const eventName = input instanceof HTMLSelectElement ? 'change' : 'input';
  input.dispatchEvent(new Event(eventName, { bubbles: true }));
}

function validForm(root: HTMLElement) {
  fill(root, 'image-locator', locator);
  fill(root, 'upstream-host', 'api.github.com');
  fill(root, 'upstream-port', '443');
}

function isAlternativeButton(button: HTMLButtonElement): boolean {
  return button.textContent?.includes('Choose another') ?? false;
}

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.restoreAllMocks());

it('submits only a pinned digest, supported platform and checked upstream once', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(202,
    { status: 'appended', serverId: 'server-1', changeRef: 'chg_command-1' }));
  const root = screen();
  fill(root, 'image-locator', 'registry.example.com/team/clock:latest');
  fill(root, 'upstream-host', 'localhost');
  fill(root, 'upstream-port', '0');
  root.querySelector('form')?.requestSubmit();
  expect(fetch).not.toHaveBeenCalled();
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  const body = registrationBody(fetch.mock.calls[0]?.[1]);
  expect(body).toMatchObject({ kind: 'hosted', locator, platform: 'linux/amd64',
    upstream: { host: 'api.github.com', port: 443 } });
  expect(body.commandId).toHaveLength(36);
});

it.each([
  ['mutable tag', 'image-locator', 'registry.example.com/team/clock:latest'],
  ['private upstream', 'upstream-host', 'localhost'],
  ['invalid port', 'upstream-port', '65536'],
  ['unsupported platform', 'image-platform', 'linux/ppc64'],
])('refuses %s before POST', (_name, field, value) => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(202));
  const root = screen();
  validForm(root);
  fill(root, field, value);
  root.querySelector('form')?.requestSubmit();
  expect(fetch).not.toHaveBeenCalled();
});

it('uses only the original command status GET after a lost reply', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(503))
    .mockResolvedValueOnce(reply(200, { status: 'unknown' }));
  const root = screen();
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.textContent).toContain('outcome is unknown'));
  const commandId = registrationBody(fetch.mock.calls[0]?.[1]).commandId;
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
  expect(fetch.mock.calls[1]?.[0]).toBe(`/api/org/integrations/changes/${commandId}`);
  expect(fetch.mock.calls[1]?.[1]?.method).toBeUndefined();
});

it('shows the queue time without inventing any check verdict', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(202,
    { status: 'appended', serverId: 'server-1', changeRef: 'chg_command-1' }))
    .mockResolvedValueOnce(reply(200, { serverId: 'server-1', attemptId: 1,
      imageDigest: digest, platform: 'linux/amd64', queuedAt: date, status: 'checking' }));
  const root = screen();
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.querySelector('#hosted-check-status')).not.toBeNull());
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(root.textContent).toContain(`Queued ${dateLabel}`));
  expect(root.textContent?.match(/No result reported/gu)).toHaveLength(4);
});

it.each(['not_run', 'unavailable', 'pass'] as const)(
  'shows returned %s checks and dates without enabling Continue', async verdict => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(202,
      { status: 'appended', serverId: 'server-1', changeRef: 'chg_command-1' }))
      .mockResolvedValueOnce(reply(200, admission(verdict,
        verdict === 'pass' ? 'admitted' : 'checking')));
    const root = screen();
    validForm(root);
    root.querySelector('form')?.requestSubmit();
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>(
      '#hosted-check-status')?.disabled).toBe(false));
    root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
    await vi.waitFor(() => expect(root.textContent).toContain(dateLabel));
    expect(root.textContent).toContain(verdict === 'not_run' ? 'Not run' :
      verdict === 'pass' ? 'Passed' : 'Unavailable');
    expect(root.querySelector<HTMLButtonElement>('#hosted-continue')?.disabled).toBe(true);
    expect(root.textContent).toContain('No person or assistant gained access');
    expect(root.textContent).toContain('Discovery is unavailable');
  });

it.each([401, 403])(
  'keeps a safe read retry and clears protected content after current %s', async status => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(202,
    { status: 'appended', serverId: 'server-1', changeRef: 'chg_command-1' }))
    .mockResolvedValueOnce(reply(503)).mockResolvedValueOnce(reply(status));
  const root = screen();
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.querySelector('#hosted-check-status')).not.toBeNull());
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(root.textContent).toContain('Status is unavailable'));
  await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>(
    '#hosted-check-status')?.disabled).toBe(false));
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(root.textContent).toContain('no longer have permission'));
  expect(root.textContent).not.toContain(locator);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it('removes earlier pass rows when a later admission read is unavailable', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(202,
    { status: 'appended', serverId: 'server-1', changeRef: 'chg_command-1' }))
    .mockResolvedValueOnce(reply(200, admission('pass', 'admitted')))
    .mockResolvedValueOnce(reply(503));
  const root = screen();
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.querySelector('#hosted-check-status')).not.toBeNull());
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(root.textContent).toContain('All four image checks passed'));
  await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>(
    '#hosted-check-status')?.disabled).toBe(false));
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(root.textContent).toContain('Status is unavailable'));
  expect(root.textContent).not.toContain('Passed');
  expect(root.querySelector<HTMLButtonElement>('#hosted-check-status')?.disabled).toBe(false);
});

it('labels an expired pass as expired and keeps Continue disabled', async () => {
  const oldExpiry = new Date(Date.now() - 1_000).toISOString();
  const expired = { ...admission('pass', 'admitted'), checks: {
    signature: { ...check('pass'), expiresAt: oldExpiry },
    licence: { ...check('pass'), expiresAt: oldExpiry },
    vulnerability: { ...scan('pass'), expiresAt: oldExpiry },
    malware: { ...scan('pass'), expiresAt: oldExpiry },
  } };
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(202,
    { status: 'appended', serverId: 'server-1', changeRef: 'chg_command-1' }))
    .mockResolvedValueOnce(reply(200, expired));
  const root = screen();
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.querySelector('#hosted-check-status')).not.toBeNull());
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(root.textContent).toContain('Expired'));
  expect(root.textContent).not.toContain('All four image checks passed');
  expect(root.querySelector<HTMLButtonElement>('#hosted-continue')?.disabled).toBe(true);
});

it('expires all four pass rows and the summary while the page is idle', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  try {
    vi.setSystemTime(Date.parse(expiry) - 1_000);
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(202,
      { serverId: 'server-1', changeRef: 'change-1' }))
      .mockResolvedValueOnce(reply(200, admission('pass', 'admitted')));
    const fixture = TestBed.createComponent(HostedInstallComponent);
    fixture.detectChanges();
    const root = fixtureElement(fixture);
    validForm(root);
    root.querySelector('form')?.requestSubmit();
    await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>(
      '#hosted-check-status')?.disabled).toBe(false));
    root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
    await vi.waitFor(() => expect(root.textContent?.match(/Passed/gu)).toHaveLength(4));
    expect(root.textContent).toContain('All four image checks passed');

    await vi.advanceTimersByTimeAsync(1_001);
    await fixture.whenStable();
    expect(root.textContent?.match(/Expired/gu)).toHaveLength(4);
    expect(root.textContent).not.toContain('All four image checks passed');
    expect(root.querySelector<HTMLButtonElement>('#hosted-continue')?.disabled).toBe(true);
    expect(fetch).toHaveBeenCalledTimes(2);
    fixture.destroy();
  } finally {
    vi.useRealTimers();
  }
});

it('rejects a punycode host before posting', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(202));
  const root = screen();
  validForm(root);
  fill(root, 'upstream-host', 'xn--a.com');
  root.querySelector('form')?.requestSubmit();
  expect(fetch).not.toHaveBeenCalled();
  await vi.waitFor(() => expect(root.textContent).toContain('a public upstream host'));
});

it('normalises an uppercase public host before posting', async () => {
  const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(202,
    { serverId: 'server-1', changeRef: 'change-1' }));
  const root = screen();
  validForm(root);
  fill(root, 'upstream-host', 'API.GITHUB.COM');
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
  expect(registrationBody(fetch.mock.calls[0]?.[1]).upstream.host).toBe('api.github.com');
});

it('keeps package details editable after a definitive 400 rejection', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(reply(400));
  const root = screen();
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.textContent).toContain('correct the package details'));
  expect(root.querySelector<HTMLInputElement>('#image-locator')?.value).toBe(locator);
  expect(root.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(false);
});

/** Display a queued attempt only after the person asks to check its status. */
async function showAdmission(result: AdmissionReply): Promise<HTMLElement>
{
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(202,
    { serverId: 'server-1', changeRef: 'change-1' }))
    .mockResolvedValueOnce(reply(200, result));
  const root = screen();
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>(
    '#hosted-check-status')?.disabled).toBe(false));
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(root.textContent).toContain('Queued'));
  return root;
}

it.each([
  ['checking', 'Waiting for dated check results'],
  ['rejected', 'Not admitted'],
  ['unavailable', 'A check is unavailable'],
  ['expired', 'The image checks have expired'],
] as const)('shows the %s server status as %s', async (status, expected) => {
  let result: AdmissionReply;
  if (status === 'checking') {
    result = { ...admission('pass', status), checks: undefined };
  } else {
    const malware: ImageChecks['malware'] = status === 'rejected' ?
      { ...scan('pass'), verdict: 'fail', reasonCodes: ['malware_found'] } :
      scan('unavailable');
    result = { ...admission('pass', status), checks: {
      ...admission('pass').checks, malware } };
  }
  const root = await showAdmission(result);
  expect(root.textContent).toContain(expected);
  expect(root.querySelector<HTMLButtonElement>('#hosted-continue')?.disabled).toBe(true);
});

it('shows a signature refusal and says later checks did not run', async () => {
  const signature: ImageChecks['signature'] = { ...check('pass'), verdict: 'fail', reasonCodes: ['unsigned'] };
  const result: AdmissionReply = { ...admission('pass', 'rejected'), checks: {
    signature, licence: { verdict: 'not_run' }, vulnerability: { verdict: 'not_run' },
    malware: { verdict: 'not_run' } } };
  const root = await showAdmission(result);
  expect(root.textContent).toContain('Signature: Failed');
  expect(root.textContent?.match(/Not run/gu)).toHaveLength(3);
  expect(root.textContent).toContain(`sha256:${digest}`);
  expect(root.textContent).not.toContain('All four image checks passed');
  expect(root.textContent).toContain('Choose another signed version');
});

it('shows a definitive licence refusal without an evidence action', async () => {
  const licence: ImageChecks['licence'] = { ...check('pass'), verdict: 'fail', reasonCodes: ['forbidden_licence'] };
  const result: AdmissionReply = { ...admission('pass', 'rejected'), checks: {
    ...admission('pass').checks, licence } };
  const root = await showAdmission(result);
  expect(root.textContent).toContain('Licence: Failed');
  expect(root.textContent).toContain('Not admitted');
  expect(root.querySelector('a[href*="licence"]')).toBeNull();
});

it('never calls an unavailable scanner failed', async () => {
  const result: AdmissionReply = { ...admission('pass', 'unavailable'), checks: {
    ...admission('pass').checks, malware: scan('unavailable') } };
  const root = await showAdmission(result);
  expect(root.textContent).toContain('Malware: Unavailable');
  expect(root.textContent).not.toContain('Malware: Failed');
  expect(root.textContent).not.toContain('All four image checks passed');
});

it('does not turn a hostile reason code into HTML or a link', async () => {
  const licence: ImageChecks['licence'] = { ...check('pass'), verdict: 'fail',
    reasonCodes: ['<a href="https://evil.example">click</a>'] };
  const result: AdmissionReply = { ...admission('pass', 'rejected'), checks: {
    ...admission('pass').checks, licence } };
  vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(reply(202,
    { serverId: 'server-1', changeRef: 'change-1' }))
    .mockResolvedValueOnce(reply(200, result));
  const root = screen();
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>(
    '#hosted-check-status')?.disabled).toBe(false));
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(root.textContent).toContain('Status is unavailable'));
  expect(root.querySelector('a[href="https://evil.example"]')).toBeNull();
  expect(root.querySelector('script')).toBeNull();
  expect(root.textContent).not.toContain('All four image checks passed');
});

it.each([200, 401, 403])(
  'ignores an old admission GET after the new package is visible: %s', async status => {
  let releaseOldRead: (response: Response) => void = () => undefined;
  const oldRead = new Promise<Response>(resolve => { releaseOldRead = resolve; });
  const signature: ImageChecks['signature'] = { ...check('pass'), verdict: 'fail', reasonCodes: ['unsigned'] };
  const rejected: AdmissionReply = { ...admission('pass', 'rejected'), checks: {
    signature, licence: { verdict: 'not_run' }, vulnerability: { verdict: 'not_run' },
    malware: { verdict: 'not_run' } } };
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(reply(202, { serverId: 'server-1', changeRef: 'change-1' }))
    .mockResolvedValueOnce(reply(200, rejected))
    .mockReturnValueOnce(oldRead)
    .mockResolvedValueOnce(reply(202, { serverId: 'server-2', changeRef: 'change-2' }))
    .mockResolvedValueOnce(reply(200, { ...admission('pass', 'checking'),
      serverId: 'server-2', checks: undefined }));
  const root = screen();
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>(
    '#hosted-check-status')?.disabled).toBe(false));
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(root.textContent).toContain('Signature: Failed'));
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  const buttons = Array.from(root.querySelectorAll('button'));
  const choose = buttons.find(isAlternativeButton);
  choose?.click();
  await vi.waitFor(() => expect(root.querySelector('form')).not.toBeNull());
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.textContent).toContain('change-2'));
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(5));
  await vi.waitFor(() => expect(root.textContent).toContain('No result reported'));
  releaseOldRead(reply(status, admission('pass', 'admitted')));
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  await vi.waitFor(() => expect(root.textContent).toContain('change-2'));
  await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>(
    '#hosted-check-status')?.disabled).toBe(false));
  expect(root.textContent).toContain('No result reported');
  expect(root.textContent).not.toContain('no longer have permission');
  expect(root.textContent).not.toContain('change-1');
  expect(root.textContent).not.toContain('All four image checks passed');
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(6));
  expect(fetch.mock.calls[5]?.[0]).toBe('/api/org/integrations/server-2/admission');
});

it('moves focus to the new image field after choosing another version', async () => {
  const signature: ImageChecks['signature'] = { ...check('pass'), verdict: 'fail', reasonCodes: ['unsigned'] };
  const rejected: AdmissionReply = { ...admission('pass', 'rejected'), checks: {
    signature, licence: { verdict: 'not_run' }, vulnerability: { verdict: 'not_run' },
    malware: { verdict: 'not_run' } } };
  const root = await showAdmission(rejected);
  const buttons = Array.from(root.querySelectorAll('button'));
  const choose = buttons.find(isAlternativeButton);
  if (!choose) throw new Error('Expected another version action');
  choose.focus();
  expect(document.activeElement).toBe(choose);
  choose.click();
  await vi.waitFor(() => expect(root.querySelector('#image-locator')).not.toBeNull());
  await vi.waitFor(() => expect(document.activeElement).toBe(root.querySelector('#image-locator')));
});

it('ignores an old successful GET after a newer GET refuses access', async () => {
  let releaseOldRead: (response: Response) => void = () => undefined;
  const oldRead = new Promise<Response>(resolve => { releaseOldRead = resolve; });
  const signature: ImageChecks['signature'] = { ...check('pass'), verdict: 'fail', reasonCodes: ['unsigned'] };
  const rejected: AdmissionReply = { ...admission('pass', 'rejected'), checks: {
    signature, licence: { verdict: 'not_run' }, vulnerability: { verdict: 'not_run' },
    malware: { verdict: 'not_run' } } };
  const fetch = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(reply(202, { serverId: 'server-1', changeRef: 'change-1' }))
    .mockResolvedValueOnce(reply(200, rejected))
    .mockReturnValueOnce(oldRead)
    .mockResolvedValueOnce(reply(202, { serverId: 'server-2', changeRef: 'change-2' }))
    .mockResolvedValueOnce(reply(403));
  const root = screen();
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>(
    '#hosted-check-status')?.disabled).toBe(false));
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(root.textContent).toContain('Signature: Failed'));
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(3));
  const buttons = Array.from(root.querySelectorAll('button'));
  buttons.find(isAlternativeButton)?.click();
  await vi.waitFor(() => expect(root.querySelector('form')).not.toBeNull());
  validForm(root);
  root.querySelector('form')?.requestSubmit();
  await vi.waitFor(() => expect(root.querySelector<HTMLButtonElement>(
    '#hosted-check-status')?.disabled).toBe(false));
  root.querySelector<HTMLButtonElement>('#hosted-check-status')?.click();
  await vi.waitFor(() => expect(root.textContent).toContain('no longer have permission'));
  releaseOldRead(reply(200, admission('pass', 'admitted')));
  await vi.waitFor(() => expect(root.textContent).not.toContain(locator));
  expect(root.textContent).not.toContain('All four image checks passed');
});
