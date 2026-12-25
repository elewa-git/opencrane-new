/** @file Follow a hosted package submission through registration and dated safety checks. */
import { signal } from '@angular/core';
import { decode, encode } from 'punycode/';
import type { z } from 'zod';
import { hostedAdmissionSchema } from '@opencrane/protocol/integrations';
import {
  hostedChangeReplySchema, hostedRegistrationReplySchema,
} from '@opencrane/protocol-tools-installation';
import { utcDateTime } from '../../presentation';
import { integrationServerUrl, registrationsUrl } from '../register-address';
import {
  AdmissionStatus, type HostedPhase, InstallPhase, InstallSource, noAdminAccess,
  PackagePlatform,
} from './installation.types';

type Admission = z.infer<typeof hostedAdmissionSchema>;
type Check = NonNullable<Admission['checks']>[keyof NonNullable<Admission['checks']>];

/** Keep the result of a single check separate from admission of the entire image. */
const CheckVerdict = {
  /** The check passed until its expiry. */
  Pass: 'pass',
  /** The image failed a required check. */
  Fail: 'fail',
  /** The scanner could not provide a result. */
  Unavailable: 'unavailable',
  /** An earlier failure stopped the remaining checks. */
  Skipped: 'not_run',
} as const satisfies Record<string, Check['verdict']>;

/** Only explain failures the admin can act on without seeing raw scanner output. */
const CheckReason = {
  /** Choose a version signed by an accepted publisher. */
  Unsigned: 'unsigned',
  /** Choose another package with an accepted licence. */
  Licence: 'forbidden_licence',
} as const;

/** Keep a complete host name within the DNS limit, excluding a trailing dot. */
const maximumHostLength = 253;
/** Start with the standard HTTPS port for a new upstream. */
const defaultPort = '443';
/** Reject ports outside the range used by TCP. */
const maximumPort = 65535;
/** Explain what to enter for either a new package or a replacement. */
const draftMessage = 'Choose an exact image and its permitted upstream.';
/** A saved registration still needs the results of its image checks. */
const queuedMessage = 'Registration saved. Check status for the admission queue.';
/** A missing or unreadable date cannot confirm the age of a check. */
const missingDate = 'No date reported';

const imageRegistry = '(?:localhost|(?:[a-z0-9-]+\\.)+[a-z0-9-]+)(?::[0-9]{1,5})?';
const imageName = '[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*';
const imagePattern = new RegExp(
  `^${imageRegistry}(?:/${imageName})+@sha256:[a-f0-9]{64}$`, 'u');
const internalSuffixes = ['localhost', 'local', 'internal', 'lan', 'home', 'svc',
  'test', 'invalid', 'example', 'onion', 'home.arpa'];

/** Check the host using the URL rules applied to registration. */
function normaliseHost(host: string): string
{
  // Match the event store's URL check before sending a registration request.
  if (/[^\p{L}\p{N}.-]/u.test(host))
    return '';
  try {
    return new URL(`https://${host}`).hostname;
  } catch {
    return '';
  }
}

/** Check that an encoded domain label represents a valid international name. */
function validPunycodeLabel(label: string): boolean
{
  try {
    const encoded = label.slice(4);
    const decoded = decode(encoded);
    if (!/[^\p{ASCII}]/u.test(decoded))
      return false;
    if (/[^\p{L}\p{M}\p{Nd}-]/u.test(decoded))
      return false;
    return encode(decoded) === encoded;
  } catch {
    return false;
  }
}

/** Reject unsupported host names before submitting the package. */
function publicHost(value: string): boolean
{
  if (value.length > maximumHostLength || !/^[a-z0-9.-]+$/u.test(value))
    return false;
  if (normaliseHost(value) !== value)
    return false;
  const labels = value.split('.');
  const suffix = labels.at(-1);
  if (!suffix || labels.length < 2 || !/[a-z]/u.test(suffix))
    return false;
  for (const internal of internalSuffixes) {
    if (value === internal || value.endsWith(`.${internal}`))
      return false;
  }
  for (const label of labels) {
    if (!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/u.test(label))
      return false;
    // Check these labels ourselves because Chromium accepts some that Node rejects.
    if (label.startsWith('xn--') && !validPunycodeLabel(label))
      return false;
  }
  return true;
}

/** Keep the package draft and ignore results that belong to an older submission. */
export class HostedInstallStore
{
  private readonly started: () => void;
  private readonly editing: () => void;
  private readonly locatorValue = signal('');
  private readonly platformValue = signal<PackagePlatform | undefined>(PackagePlatform.Amd64);
  private readonly upstreamHostValue = signal('');
  private readonly upstreamPortValue = signal(defaultPort);
  private readonly phaseValue = signal<HostedPhase>(InstallPhase.Draft);
  private readonly busyValue = signal(false);
  private readonly messageValue = signal(draftMessage);
  private readonly admissionValue = signal<Admission | undefined>(undefined);
  private readonly changeRefValue = signal('');

  /** Show the image reference including the exact digest entered for review. */
  readonly locator = this.locatorValue.asReadonly();
  /** Identify the platform on which the selected image will run. */
  readonly platform = this.platformValue.asReadonly();
  /** Show the host the admin proposes to allow for this package. */
  readonly upstreamHost = this.upstreamHostValue.asReadonly();
  /** Keep the port as entered until the draft is checked. */
  readonly upstreamPort = this.upstreamPortValue.asReadonly();
  /** Decide when to offer editing, a status check or a return to the list. */
  readonly phase = this.phaseValue.asReadonly();
  /** Disable duplicate requests while the original action is pending. */
  readonly busy = this.busyValue.asReadonly();
  /** Explain the latest registration result or the action needed next. */
  readonly message = this.messageValue.asReadonly();
  /** Show the dated checks returned for this submission when available. */
  readonly admission = this.admissionValue.asReadonly();
  /** Retain the saved reference so a later check reads the original change. */
  readonly changeRef = this.changeRefValue.asReadonly();

  private commandId = '';
  private serverId = '';
  private accessGeneration = 0;
  private expiryTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly currentTime = signal(Date.now());

  /** Keep the source selector in step with this package submission. */
  constructor(started: () => void, editing: () => void)
  {
    this.started = started;
    this.editing = editing;
  }

  /** Cancel the next expiry check when leaving the page. */
  close(): void
  {
    this.clearExpiryTimer();
  }

  /** Keep the exact image reference entered by the administrator. */
  editLocator(value: string): void
  {
    this.locatorValue.set(value);
  }
  /** Clear an unsupported selection so the previous platform cannot be submitted instead. */
  editPlatform(value: string): void
  {
    const selected = hostedAdmissionSchema.shape.platform.safeParse(value);
    this.platformValue.set(selected.data);
  }

  /** Keep the upstream host with the package being reviewed. */
  editHost(value: string): void
  {
    this.upstreamHostValue.set(value);
  }
  /** Keep the upstream port as entered until the form is checked. */
  editPort(value: string): void
  {
    this.upstreamPortValue.set(value);
  }

  /** Discard the refused package and ignore any later reply about it. */
  chooseAnotherVersion(): void
  {
    if (this.admission()?.status !== AdmissionStatus.rejected)
      return;
    this.accessGeneration += 1;
    this.commandId = '';
    this.serverId = '';
    this.busyValue.set(false);
    this.changeRefValue.set('');
    this.setAdmission(undefined);
    this.locatorValue.set('');
    this.phaseValue.set(InstallPhase.Draft);
    this.messageValue.set(draftMessage);
    this.editing();
  }

  /** Explain whether the administrator needs a signed image or another version. */
  alternativeLabel(): string
  {
    if (this.admission()?.checks?.signature.verdict === CheckVerdict.Fail) {
      return 'Choose another signed version';
    }
    return 'Choose another version';
  }

  /** Register the exact package once and retain the reference for a status check. */
  async submit(): Promise<void>
  {
    if (this.phase() !== InstallPhase.Draft || this.busy())
      return;
    const port = Number(this.upstreamPort());
    const host = normaliseHost(this.upstreamHost());
    const platform = this.platform();
    if (!platform || !this.validDetails(host, port)) {
      const details = 'Enter a sha256 image digest, a public upstream host and a port from 1 to ';
      this.messageValue.set(details + maximumPort + '.');
      return;
    }
    this.commandId = crypto.randomUUID();
    this.started();
    this.phaseValue.set(InstallPhase.Checking);
    this.busyValue.set(true);
    this.messageValue.set('Sending the package for admission checks…');
    const generation = this.accessGeneration;
    const body = {
      kind: InstallSource.Hosted,
      locator: this.locator(),
      platform,
      upstream: { host, port },
      commandId: this.commandId,
    };
    try {
      const request = {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      };
      const response = await fetch(registrationsUrl, request);
      if (generation !== this.accessGeneration || this.lostAccess(response))
        return;
      if (response.status === 400) {
        this.commandId = '';
        this.phaseValue.set(InstallPhase.Draft);
        const refusal = 'The server refused these details. Please correct the package details.';
        this.messageValue.set(refusal);
        return;
      }
      if (!response.ok) {
        this.unknownOutcome();
        return;
      }
      const result = hostedRegistrationReplySchema.parse(await response.json());
      if (generation !== this.accessGeneration)
        return;
      this.serverId = result.serverId;
      this.changeRefValue.set(result.changeRef);
      this.phaseValue.set(InstallPhase.Queued);
      this.messageValue.set(queuedMessage);
    } catch (error) {
      const cause = error instanceof Error ? error.name : typeof error;
      console.warn('Package registration unavailable', { cause });
      if (generation === this.accessGeneration)
        this.unknownOutcome();
    } finally {
      if (generation === this.accessGeneration)
        this.busyValue.set(false);
    }
  }

  /** Check the image digest, host and port before registration. */
  private validDetails(host: string, port: number): boolean
  {
    if (!imagePattern.test(this.locator()) ||
        !publicHost(host) ||
        !Number.isInteger(port) || port < 1 || port > maximumPort) {
      return false;
    }
    return true;
  }

  /** Follow the original request without registering the package again. */
  async checkStatus(): Promise<void>
  {
    if (this.busy() || this.phase() === InstallPhase.AccessLost || !this.commandId)
      return;
    this.busyValue.set(true);
    const generation = this.accessGeneration;
    try {
      if (!this.serverId) {
        await this.readOriginalChange(generation);
      } else {
        await this.readAdmission(generation);
      }
    } catch (error) {
      const cause = error instanceof Error ? error.name : typeof error;
      console.warn('Package admission unavailable', { cause });
      if (generation === this.accessGeneration) {
        this.setAdmission(undefined);
        const failure = 'Status is unavailable. Check status again when the service responds.';
        this.messageValue.set(failure);
      }
    } finally {
      if (generation === this.accessGeneration)
        this.busyValue.set(false);
    }
  }

  /** Recover the selected server from its original registration result. */
  private async readOriginalChange(generation: number): Promise<void>
  {
    const command = encodeURIComponent(this.commandId);
    const response = await fetch(`${registrationsUrl}/changes/${command}`);
    if (generation !== this.accessGeneration || this.lostAccess(response))
      return;
    if (!response.ok)
      throw new Error('Change status unavailable');
    const result = hostedChangeReplySchema.parse(await response.json());
    if (generation !== this.accessGeneration)
      return;
    if (result.status !== hostedChangeReplySchema.shape.status.enum.applied || !result.serverId) {
      this.unknownOutcome();
      return;
    }
    this.serverId = result.serverId;
    this.phaseValue.set(InstallPhase.Queued);
    this.messageValue.set(queuedMessage);
  }

  /** Read the saved package checks for the current server. */
  private async readAdmission(generation: number): Promise<void>
  {
    const address = integrationServerUrl(this.serverId);
    const response = await fetch(`${address}/admission`);
    if (generation !== this.accessGeneration || this.lostAccess(response))
      return;
    if (!response.ok)
      throw new Error('Admission unavailable');
    const result = hostedAdmissionSchema.parse(await response.json());
    if (generation !== this.accessGeneration)
      return;
    this.setAdmission(result);
    this.phaseValue.set(InstallPhase.Queued);
    this.messageValue.set(this.admissionMessage(result));
  }

  /** Explain whether the checks are current, refused or still unavailable. */
  private admissionMessage(result: Admission): string
  {
    const status = result.status;
    if (status === AdmissionStatus.admitted && this.allCurrent(result.checks)) {
      return 'All four image checks passed. Discovery is unavailable.';
    }
    if (status === AdmissionStatus.admitted)
      return 'Current image checks are unavailable. Discovery is unavailable.';
    if (status === AdmissionStatus.expired)
      return 'The image checks have expired. Discovery is unavailable.';
    if (status === AdmissionStatus.rejected)
      return 'Not admitted. An image check failed.';
    if (status === AdmissionStatus.unavailable) {
      return 'A check is unavailable. The image needs a dated result for that check.';
    }
    return 'Waiting for dated check results. No scanner result has been returned.';
  }

  /** Describe a failed check using its reported reason. */
  checkReason(check: Check | undefined): string | undefined
  {
    if (!check || check.verdict !== CheckVerdict.Fail)
      return undefined;
    if (check.reasonCodes.includes(CheckReason.Unsigned)) {
      return 'This image has no accepted publisher signature.';
    }
    if (check.reasonCodes.includes(CheckReason.Licence)) {
      return 'This licence is not accepted for an installed package.';
    }
    return 'The check did not accept this image.';
  }

  /** Require every reported check to pass and remain in date. */
  private allCurrent(checks: Admission['checks']): boolean
  {
    if (!checks)
      return false;
    for (const check of Object.values(checks)) {
      if (check.verdict !== CheckVerdict.Pass || Date.parse(check.expiresAt) <= this.currentTime())
        return false;
    }
    return true;
  }

  /** Distinguish a missing result from a check that did not run. */
  checkLabel(check: Check | undefined): string
  {
    if (!check)
      return 'No result reported';
    if (check.verdict === CheckVerdict.Skipped)
      return 'Not run';
    if (check.verdict === CheckVerdict.Unavailable)
      return 'Unavailable';
    if (check.verdict === CheckVerdict.Fail)
      return 'Failed';
    if (Date.parse(check.expiresAt) <= this.currentTime())
      return 'Expired';
    return 'Passed';
  }

  /** Date completed checks only. */
  checkDate(check: Check | undefined): string | undefined
  {
    if (!check || check.verdict === CheckVerdict.Skipped)
      return undefined;
    return this.date(check.checkedAt);
  }

  /** Format the reported date and explain unavailable values. */
  date(value: string | undefined): string
  {
    if (!value)
      return missingDate;
    if (Number.isNaN(Date.parse(value)))
      return missingDate;
    return utcDateTime(value);
  }

  /** Keep the original request available when registration cannot be confirmed. */
  private unknownOutcome(): void
  {
    this.phaseValue.set(InstallPhase.Uncertain);
    this.messageValue.set('The registration outcome is unknown. Check status for this request.');
  }

  /** Update the displayed checks and calculate their next expiry. */
  private setAdmission(result: Admission | undefined): void
  {
    this.clearExpiryTimer();
    this.currentTime.set(Date.now());
    this.admissionValue.set(result);
    if (result)
      this.scheduleExpiry(result);
  }

  /** Refresh the display when the next passing check expires. */
  private scheduleExpiry(result: Admission): void
  {
    // Wake when the next pass expires so an idle page stops showing it as current.
    if (!result.checks)
      return;
    let nextExpiry = Infinity;
    for (const check of Object.values(result.checks)) {
      if (check.verdict !== CheckVerdict.Pass)
        continue;
      const expiry = Date.parse(check.expiresAt);
      if (expiry > this.currentTime() && expiry < nextExpiry)
        nextExpiry = expiry;
    }
    if (nextExpiry === Infinity)
      return;
    const delay = Math.max(1, nextExpiry - Date.now());
    this.expiryTimer = setTimeout(this.refreshExpiry.bind(this, result), delay);
  }

  /** Recheck the dated results when one of the previous passes expires. */
  private refreshExpiry(result: Admission): void
  {
    this.currentTime.set(Date.now());
    this.messageValue.set(this.admissionMessage(result));
    this.scheduleExpiry(result);
  }

  /** Stop a scheduled check before replacing the current result. */
  private clearExpiryTimer(): void
  {
    if (this.expiryTimer === undefined)
      return;
    clearTimeout(this.expiryTimer);
    this.expiryTimer = undefined;
  }

  /** Clear the package details when the server refuses further access. */
  private lostAccess(response: Response): boolean
  {
    if (response.status !== 401 && response.status !== 403)
      return false;
    this.accessGeneration += 1;
    this.locatorValue.set('');
    this.upstreamHostValue.set('');
    this.upstreamPortValue.set('');
    this.setAdmission(undefined);
    this.changeRefValue.set('');
    this.commandId = '';
    this.serverId = '';
    this.busyValue.set(false);
    this.phaseValue.set(InstallPhase.AccessLost);
    this.messageValue.set(noAdminAccess);
    return true;
  }
}
