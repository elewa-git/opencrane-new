/** @file Keep an installation draft and check the original request before offering a retry. */
import { computed, signal } from '@angular/core';
import {
  mcpDiscoveryStatusSchema, remoteRegistrationReplySchema,
} from '@opencrane/protocol-tools-installation';
import type { DiscoveryStatus } from '@opencrane/protocol-tools-installation/types';
import type { PresentationState } from '../../presentation';

type InstallSource = 'remote' | 'hosted' | 'catalogue';

/** Start with a remote address unless the link explicitly requests the catalogue. */
function initialSource(): InstallSource {
  const query = new URLSearchParams(globalThis.location.search);
  return query.get('source') === 'catalogue' ? 'catalogue' : 'remote';
}

const REFUSED_ADDRESS_DETAIL = 'Use a public HTTPS hostname. IP addresses, including private '
  + 'addresses, are not accepted. Nothing was registered.';

type InstallationFocus = {
  address: () => void;
  status: () => void;
  access: () => void;
};

/** Control remote registration and discovery while the admin stays on this page. */
export class McpInstallStore {
  private readonly focus: InstallationFocus;
  /** Resume discovery for a specific server when the page opened from its details. */
  readonly serverId = new URLSearchParams(globalThis.location.search).get('server');
  private readonly locatorValue = signal('');
  private readonly sourceValue = signal<InstallSource>(initialSource());
  private readonly phaseValue = signal<
    'draft' | 'checking' | 'unknown' | 'needs_input' | 'failed' | 'access' | 'refused'
  >('draft');
  private readonly busyValue = signal(false);
  private readonly changeRefValue = signal('');
  private readonly discoveredServerIdValue = signal('');
  private readonly inventoryValue = signal<DiscoveryStatus['inventory']>(undefined);
  private readonly messageValue = signal('Enter the server address to discover its tools.');

  /** Keep the entered or selected HTTPS address ready for review. */
  readonly locator = this.locatorValue.asReadonly();
  /** Choose between a remote address, a catalogue search and a hosted package. */
  readonly source = this.sourceValue.asReadonly();
  /** Tell the form when the admin can edit, check progress or review a result. */
  readonly phase = this.phaseValue.asReadonly();
  /** Prevent a second submission while the current request is in flight. */
  readonly busy = this.busyValue.asReadonly();
  /** Use the original request reference when checking an uncertain outcome. */
  readonly changeRef = this.changeRefValue.asReadonly();
  /** Link to the server whose tools the admin can now review. */
  readonly discoveredServerId = this.discoveredServerIdValue.asReadonly();
  /** Expose the checked tools and server information returned by discovery. */
  readonly inventory = this.inventoryValue.asReadonly();
  /** Explain the latest result or the next action the admin can take. */
  readonly message = this.messageValue.asReadonly();
  /** Keep the title in step with the selected source and registration progress. */
  readonly heading = computed(() => {
    if (this.serverId) return 'Review MCP server';
    if (this.source() === 'hosted' && this.phase() !== 'draft') return 'Package admission';
    return 'Add an integration';
  });

  /** Keep the focus targets local to this visit to the installation screen. */
  constructor(focus: InstallationFocus) {
    this.focus = focus;
  }

  /** Keep the chosen source fixed while a package is being checked. */
  startedPackage(): void {
    this.phaseValue.set('checking');
  }

  /** Allow the source to change again after a package is refused. */
  editingPackage(): void {
    this.phaseValue.set('draft');
  }

  /** Recover an existing registration by checking its status before offering another submission. */
  start(): void {
    if (this.serverId) {
      this.phaseValue.set('unknown');
      void this.check();
      return;
    }
    const savedAddress = sessionStorage.getItem('mcp-registration');
    if (!savedAddress) return;
    this.sourceValue.set('remote');
    this.locatorValue.set(savedAddress);
    this.phaseValue.set('unknown');
    this.messageValue.set('Outcome unknown. Check status to restore your change.');
  }

  /** Allow a refused address to be corrected before trying again. */
  editAddress(address: string): void {
    this.locatorValue.set(address);
    if (this.phase() !== 'refused') return;
    this.phaseValue.set('draft');
    this.messageValue.set('Enter the server address to discover its tools.');
  }

  /** Copy the suggested address into the draft so an admin can inspect it before registration. */
  useAddress(address: string): void {
    if (this.phase() !== 'draft') return;
    this.locatorValue.set(address);
    this.sourceValue.set('remote');
    this.messageValue.set('Check this address before registering. You can review the tools next.');
    globalThis.setTimeout(this.focus.address, 0);
  }

  /**
   * Allow a new source after a refusal while keeping an active discovery tied to its original
   * source.
   */
  chooseSource(source: InstallSource): void {
    if (this.phase() === 'refused') {
      this.phaseValue.set('draft');
      this.messageValue.set('Enter the server address to discover its tools.');
    }
    if (this.phase() !== 'draft') return;
    this.sourceValue.set(source);
  }

  /** Keep the address available for recovery before registering it. */
  async submit(): Promise<void> {
    if (this.busy() || this.phase() !== 'draft') return;
    if (!this.isValidAddress(this.locator())) {
      this.messageValue.set('Enter an HTTPS address without credentials, a query or a fragment.');
      return;
    }

    sessionStorage.setItem('mcp-registration', this.locator());
    this.busyValue.set(true);
    this.phaseValue.set('checking');
    this.messageValue.set('Registering server…');
    this.focusStatus();

    try {
      const response = await fetch('/api/org/integrations', this.registrationRequest());
      if (this.clearOnAccessLoss(response)) return;
      if (response.status === 400) {
        this.phaseValue.set('refused');
        this.messageValue.set('This address was refused.');
        sessionStorage.removeItem('mcp-registration');
        return;
      }
      if (!response.ok) {
        this.setUnknown();
        return;
      }
      const registration = await this.readRegistrationReply(response);
      this.changeRefValue.set(registration.changeRef);
      this.messageValue.set('Validating the server and discovering tools…');
    } catch {
      this.setUnknown();
    } finally {
      this.busyValue.set(false);
    }
  }

  /** Follow discovery or the original registration without submitting another request. */
  async check(): Promise<void> {
    if (this.busy()) return;
    this.busyValue.set(true);
    this.messageValue.set('Checking server status…');
    try {
      const response = await fetch(this.discoveryUrl());
      if (this.clearOnAccessLoss(response)) return;
      if (response.status === 404 && !this.serverId) {
        this.phaseValue.set('draft');
        this.messageValue.set('No registration was found. You can submit this source.');
        sessionStorage.removeItem('mcp-registration');
        globalThis.setTimeout(this.focus.address, 0);
        return;
      }
      if (!response.ok) {
        throw new Error('Discovery status is unavailable');
      }
      const status = mcpDiscoveryStatusSchema.parse(await response.json());
      this.applyDiscoveryStatus(status);
    } catch {
      this.setUnknown();
    } finally {
      this.busyValue.set(false);
    }
  }

  /** Choose the status display for the current registration step. */
  presentationState(): PresentationState {
    if (this.busy()) return 'checking';
    if (this.phase() === 'unknown') return 'unknown';
    const phase = this.phase();
    if (phase === 'access') return 'access_changed';
    return phase;
  }

  /** Show a refusal explanation when the status check has finished. */
  refusalDetail(): string | undefined {
    if (this.busy()) return undefined;
    if (this.phase() === 'refused') return REFUSED_ADDRESS_DETAIL;
    return undefined;
  }

  /** Open tool review for the newly discovered server. */
  toolsUrl(): string {
    return `/org/integrations/${encodeURIComponent(this.discoveredServerId())}/tools`;
  }

  /** Clear the saved registration before offering a different address. */
  another(): void {
    sessionStorage.removeItem('mcp-registration');
    this.locatorValue.set('');
    this.phaseValue.set('draft');
    this.inventoryValue.set(undefined);
    this.changeRefValue.set('');
    this.discoveredServerIdValue.set('');
    this.messageValue.set('Enter the server address to discover its tools.');
    globalThis.setTimeout(this.focus.address, 0);
  }

  /** Forget the recovery address only after its own discovery has finished. */
  private applyDiscoveryStatus(status: DiscoveryStatus): void {
    if (!this.serverId && status.state !== 'checking'
      && sessionStorage.getItem('mcp-registration') === this.locator()) {
      sessionStorage.removeItem('mcp-registration');
    }
    this.phaseValue.set(status.state);
    this.changeRefValue.set(status.changeRef);
    this.discoveredServerIdValue.set(status.serverId);
    this.inventoryValue.set(status.inventory);
    this.messageValue.set(this.discoveryMessage(status.state, status.reason));
  }

  /** Explain what prevented discovery and which action the admin can take safely. */
  private discoveryMessage(state: DiscoveryStatus['state'], reason?: string): string {
    if (state === 'checking') {
      return 'Validating the server and discovering tools…';
    }
    if (reason === 'discovery_sign_in') {
      return 'The server requires sign-in before sharing its tools. OpenCrane can’t sign in during '
        + 'discovery yet. Ask the provider about a public tool list. Keep credentials out of the URL.';
    }
    if (reason === 'discovery_denied') {
      return 'The server refused access to its tool list. Check the address and ask the provider '
        + 'whether your organisation can use this endpoint.';
    }
    if (reason === 'connection_required') {
      return 'The server needs sign-in or more access. We can’t list its tools yet.';
    }
    if (reason === 'protocol_refused') {
      return 'We couldn’t read this server’s tool list. Check that it supports MCP 2026-07-28.';
    }
    if (state === 'needs_input') return 'Pending review. These tools are blocked.';
    return 'Server rejected. The address, protocol or tool inventory did not pass validation.';
  }

  /** Require HTTPS and reject credentials, a query or a fragment. */
  private isValidAddress(address: string): boolean {
    try {
      const url = new URL(address);
      return url.protocol === 'https:' && !url.username && !url.password
        && !url.search && !url.hash;
    } catch {
      return false;
    }
  }

  /** Send the reviewed remote address as the registration body. */
  private registrationRequest(): RequestInit {
    return {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ locator: this.locator() }),
    };
  }

  /** Accept only a response containing the expected change reference. */
  private async readRegistrationReply(response: Response): Promise<{ changeRef: string }> {
    return remoteRegistrationReplySchema.parse(await response.json());
  }

  /** Check discovery by server ID when known or by the submitted address. */
  private discoveryUrl(): string {
    if (this.serverId) {
      return `/api/org/integrations/${encodeURIComponent(this.serverId)}/discovery`;
    }
    return `/api/org/integrations/discovery?locator=${encodeURIComponent(this.locator())}`;
  }

  /** Treat lost sign-in and lost admin rights as reasons to discard private discovery details. */
  private clearOnAccessLoss(response: Response): boolean {
    if (response.status !== 401 && response.status !== 403) return false;
    this.accessLost();
    return true;
  }

  /**
   * Clear the address and tool list from the page and remove the saved registration from this
   * tab.
   */
  accessLost(): void {
    this.inventoryValue.set(undefined);
    this.changeRefValue.set('');
    this.locatorValue.set('');
    this.discoveredServerIdValue.set('');
    sessionStorage.removeItem('mcp-registration');
    this.phaseValue.set('access');
    this.messageValue.set('You no longer have permission. Ask an Owner or Admin.');
    globalThis.setTimeout(this.focus.access, 0);
  }

  /** Keep an uncertain registration available for a later check. */
  private setUnknown(): void {
    this.phaseValue.set('unknown');
    this.messageValue.set('We could not confirm the change. Check status before continuing.');
  }

  /** Wait for the status panel to render before moving focus. */
  private focusStatus = (): void => {
    globalThis.setTimeout(this.focus.status, 0);
  };
}
