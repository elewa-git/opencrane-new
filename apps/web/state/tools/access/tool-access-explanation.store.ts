/** @file Load a tool permission explanation for one requester and assistant. */

import { signal, type Signal } from '@angular/core';
import { toolExplanationNamePattern } from '@opencrane/protocol-tools-access';
import {
  toolAccessExplanationSchema,
} from '@opencrane/protocol-people-inventory';
import type { ToolAccessExplanation } from '@opencrane/protocol-people-inventory/types';
import { isRecordId } from '@opencrane/protocol-record-ids';

import { integrationServerUrl } from '../register-address';
import { AccessCheck, unnamedRequester } from './tool-access.types';

/** Keep the latest permission check for a tool, person and assistant. */
export class ToolAccessExplanationStore
{
  private readonly stateValue = signal<AccessCheck>(AccessCheck.Loading);
  private readonly explanationValue = signal<ToolAccessExplanation | undefined>(undefined);
  private readonly refreshingValue = signal(false);
  private readonly failedRefreshValue = signal(false);
  private readonly toolNameValue = signal('');
  private readonly requesterNameValue = signal(unnamedRequester);
  private readonly assistantNameValue = signal('Personal assistant');

  /** Tell the page whether it can show an explanation or must ask for another check. */
  readonly state = this.stateValue.asReadonly();
  /** Expose only the last checked explanation while the member retains access. */
  readonly explanation = this.explanationValue.asReadonly();
  /** Keep the previous result visible during a new check. */
  readonly refreshing = this.refreshingValue.asReadonly();
  /** Warn that a failed refresh left the previous result on screen. */
  readonly failedRefresh = this.failedRefreshValue.asReadonly();
  /** Name the tool selected for this permission check. */
  readonly toolName = this.toolNameValue.asReadonly();
  /** Name the person requesting access to the tool. */
  readonly requesterName = this.requesterNameValue.asReadonly();
  /** Name the assistant that would use the tool. */
  readonly assistantName = this.assistantNameValue.asReadonly();
  private readonly requests = new Set<AbortController>();
  private generation = 0;
  private accessLost = false;
  private destroyed = false;
  private requesterId = '';
  private assistantId = '';

  private readonly serverId: Signal<string>;
  private readonly focusRefusal: () => void;

  /** Match each explanation to the current server and let the page handle lost access. */
  constructor(serverId: Signal<string>, focusRefusal: () => void)
  {
    this.serverId = serverId;
    this.focusRefusal = focusRefusal;
  }

  /** Check all values in the address before requesting an access explanation. */
  start(search: string): void
  {
    const query = new URLSearchParams(search);
    const requesterId = query.get('requester');
    const assistantId = query.get('assistant');
    const toolName = query.get('tool');
    if (!requesterId || !assistantId || !toolName ||
        !isRecordId(this.serverId()) || !isRecordId(requesterId) ||
        !isRecordId(assistantId) || !toolExplanationNamePattern.test(toolName) ||
        query.getAll('requester').length !== 1 ||
        query.getAll('assistant').length !== 1 || query.getAll('tool').length !== 1) {
      this.stateValue.set(AccessCheck.Incomplete);
      return;
    }
    this.requesterId = requesterId;
    this.assistantId = assistantId;
    this.toolNameValue.set(toolName);
    void this.read();
  }

  /** Invalidate pending reads so this page cannot show results after closing. */
  close(): void
  {
    this.destroyed = true;
    this.abortReads();
  }

  /** Check access again without overlapping another refresh. */
  retry(): void
  {
    if (this.refreshing() || this.accessLost)
      return;
    this.refreshingValue.set(true);
    this.failedRefreshValue.set(false);
    void this.read();
  }

  /** Use the latest explanation for this request and keep its check time. */
  private async read(): Promise<void>
  {
    const generation = ++this.generation;
    const request = new AbortController();
    this.requests.add(request);
    const parameters = new URLSearchParams({
      requesterId: this.requesterId, assistantId: this.assistantId, toolName: this.toolName(),
    });
    const address = integrationServerUrl(this.serverId());
    const url = `${address}/access/explanation?${parameters.toString()}`;
    try {
      const response = await fetch(url, {
        headers: { accept: 'application/json' }, signal: request.signal,
      });
      // Process every refusal before dropping an older reply. An older read can revoke this page.
      if (response.status === 401 || response.status === 403) {
        this.loseAccess(response.status);
        return;
      }
      if (this.ignore(generation))
        return;
      if (response.status === 400) {
        this.explanationValue.set(undefined);
        this.toolNameValue.set('');
        this.stateValue.set(AccessCheck.Incomplete);
        return;
      }
      if (!response.ok)
        throw new Error('Explanation read failed');
      const parsed = toolAccessExplanationSchema.parse(await response.json());
      if (this.ignore(generation))
        return;
      if (parsed.serverId !== this.serverId() || parsed.requesterId !== this.requesterId ||
          parsed.assistantId !== this.assistantId || parsed.toolName !== this.toolName()) {
        throw new Error('Explanation context changed');
      }
      this.explanationValue.set(parsed);
      this.failedRefreshValue.set(false);
      this.stateValue.set(AccessCheck.Ready);
    } catch {
      if (this.ignore(generation))
        return;
      if (this.explanation()) {
        this.failedRefreshValue.set(true);
      } else {
        this.stateValue.set(AccessCheck.Failed);
      }
    } finally {
      this.requests.delete(request);
      if (!this.ignore(generation))
        this.refreshingValue.set(false);
    }
  }

  /** Discard replies after navigation, a refusal or a more recent request. */
  private ignore(generation: number): boolean
  {
    return this.destroyed || this.accessLost || generation !== this.generation;
  }

  /** Remove the protected explanation and prevent pending reads from restoring it. */
  private loseAccess(status: number): void
  {
    if (this.accessLost || this.destroyed)
      return;
    this.accessLost = true;
    this.generation += 1;
    this.abortReads();
    this.explanationValue.set(undefined);
    this.toolNameValue.set('');
    this.requesterNameValue.set('');
    this.assistantNameValue.set('');
    this.failedRefreshValue.set(false);
    this.refreshingValue.set(false);
    this.stateValue.set(status === 401 ? AccessCheck.SignIn : AccessCheck.Refused);
    this.focusRefusal();
  }

  /** Stop each outstanding request when the explanation closes. */
  private abortReads(): void
  {
    for (const request of this.requests)
      request.abort();
    this.requests.clear();
  }
}
