import { SharedState, type PresentationState } from '../../../shared-state/shared-state';
import { IntegrationsAccessLost } from '../elements/integrations-access-lost.component';
import { AddFlowSteps } from '../elements/add-flow-steps.component';
import { RegistrySearch } from './registry-search.component';
import { HostedInstall } from './hosted-install.component';
import { DOCUMENT } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
  type OnInit,
} from '@angular/core';
import { z } from 'zod';

type InstallSource = 'remote' | 'hosted' | 'catalogue';

/** Start with a remote address unless the link explicitly requests the catalogue. */
function initialSource(): InstallSource {
  const query = new URLSearchParams(globalThis.location.search);
  return query.get('source') === 'catalogue' ? 'catalogue' : 'remote';
}

const REFUSED_ADDRESS_DETAIL = 'Use a public HTTPS hostname. IP addresses, including private '
  + 'addresses, are not accepted. Nothing was registered.';

const statusSchema = z.object({
  serverId: z.string(),
  changeRef: z.string(),
  state: z.enum(['checking', 'needs_input', 'failed']),
  reason: z.string().optional(),
  inventory: z.object({
    schemaDigest: z.string(),
    serverInfo: z.object({
      name: z.string(),
      version: z.string(),
    }).default({ name: 'Server', version: 'Version not provided' }),
    tools: z.array(z.object({
      name: z.string(),
      revision: z.string(),
      definition: z.string().default('Definition not stored; rediscovery required.'),
      readOnly: z.boolean().default(false),
      destructive: z.boolean().default(false),
    })).default([]),
  }).optional(),
});

type DiscoveryStatus = z.infer<typeof statusSchema>;

@Component({
  selector: 'oc-mcp-install',
  imports: [SharedState, RegistrySearch, IntegrationsAccessLost, AddFlowSteps, HostedInstall],
  templateUrl: './mcp-install.component.html',
  styleUrl: './mcp-install.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class McpInstall implements OnInit {
  private readonly document = inject(DOCUMENT);
  protected readonly toolGroups = [true, false];
  protected readonly serverId = new URLSearchParams(globalThis.location.search).get('server');
  protected readonly locator = signal('');
  protected readonly source = signal<InstallSource>(initialSource());
  protected readonly phase = signal<
    'draft' | 'checking' | 'unknown' | 'needs_input' | 'failed' | 'access' | 'refused'
  >('draft');
  protected readonly busy = signal(false);
  protected readonly changeRef = signal('');
  protected readonly discoveredServerId = signal('');
  protected readonly inventory = signal<DiscoveryStatus['inventory']>(undefined);
  protected readonly message = signal('Enter the server address to discover its tools.');
  protected readonly heading = computed(() => {
    if (this.serverId) return 'Review MCP server';
    if (this.source() === 'hosted' && this.phase() !== 'draft') return 'Package admission';
    return 'Add an integration';
  });

  /** Recover an existing registration by checking its status before offering another submission. */
  ngOnInit(): void {
    if (this.serverId) {
      this.phase.set('unknown');
      void this.check();
      return;
    }
    const savedAddress = sessionStorage.getItem('mcp-registration');
    if (!savedAddress) return;
    this.source.set('remote');
    this.locator.set(savedAddress);
    this.phase.set('unknown');
    this.message.set('Outcome unknown. Check status to restore your change.');
  }

  /** Allow a refused address to be corrected before trying again. */
  protected editAddress(address: string): void {
    this.locator.set(address);
    if (this.phase() !== 'refused') return;
    this.phase.set('draft');
    this.message.set('Enter the server address to discover its tools.');
  }

  /** Copy the suggested address into the draft so an admin can inspect it before registration. */
  protected useAddress(address: string): void {
    if (this.phase() !== 'draft') return;
    this.locator.set(address);
    this.source.set('remote');
    this.message.set('Check this address before registering. You can review the tools next.');
    globalThis.setTimeout(this.focusAddress, 0);
  }

  /**
   * Allow a new source after a refusal while keeping an active discovery tied to its original
   * source.
   */
  protected chooseSource(source: InstallSource): void {
    if (this.phase() === 'refused') {
      this.phase.set('draft');
      this.message.set('Enter the server address to discover its tools.');
    }
    if (this.phase() !== 'draft') return;
    this.source.set(source);
  }

  /** Keep the address available for recovery before registering it. */
  protected async submit(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy() || this.phase() !== 'draft') return;
    if (!this.isValidAddress(this.locator())) {
      this.message.set('Enter an HTTPS address without credentials, a query or a fragment.');
      return;
    }

    sessionStorage.setItem('mcp-registration', this.locator());
    this.busy.set(true);
    this.phase.set('checking');
    this.message.set('Registering server…');
    this.focusStatus();

    try {
      const response = await fetch('/api/org/integrations', this.registrationRequest());
      if (this.clearOnAccessLoss(response)) return;
      if (response.status === 400) {
        this.phase.set('refused');
        this.message.set('This address was refused.');
        sessionStorage.removeItem('mcp-registration');
        return;
      }
      if (!response.ok) {
        this.setUnknown();
        return;
      }
      const registration = await this.readRegistrationReply(response);
      this.changeRef.set(registration.changeRef);
      this.message.set('Validating the server and discovering tools…');
    } catch {
      this.setUnknown();
    } finally {
      this.busy.set(false);
    }
  }

  /** Follow discovery or the original registration without submitting another request. */
  protected async check(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set('Checking server status…');
    try {
      const response = await fetch(this.discoveryUrl());
      if (this.clearOnAccessLoss(response)) return;
      if (response.status === 404 && !this.serverId) {
        this.phase.set('draft');
        this.message.set('No registration was found. You can submit this source.');
        sessionStorage.removeItem('mcp-registration');
        globalThis.setTimeout(this.focusAddress, 0);
        return;
      }
      if (!response.ok) {
        throw new Error('Discovery status is unavailable');
      }
      const rawReply: unknown = await response.json();
      const status = statusSchema.parse(rawReply);
      this.applyDiscoveryStatus(status);
    } catch {
      this.setUnknown();
    } finally {
      this.busy.set(false);
    }
  }

  /** Choose the status display for the current registration step. */
  protected presentationState(): PresentationState {
    if (this.busy()) return 'checking';
    if (this.phase() === 'unknown') return 'unknown';
    const phase = this.phase();
    if (phase === 'access') return 'access_changed';
    return phase;
  }

  /** Show a refusal explanation when the status check has finished. */
  protected refusalDetail(): string | undefined {
    if (this.busy()) return undefined;
    if (this.phase() === 'refused') return REFUSED_ADDRESS_DETAIL;
    return undefined;
  }

  /** Open tool review for the newly discovered server. */
  protected toolsUrl(): string {
    return `/org/integrations/${encodeURIComponent(this.discoveredServerId())}/tools`;
  }

  /** Clear the saved registration before offering a different address. */
  protected another(): void {
    sessionStorage.removeItem('mcp-registration');
    this.locator.set('');
    this.phase.set('draft');
    this.inventory.set(undefined);
    this.changeRef.set('');
    this.discoveredServerId.set('');
    this.message.set('Enter the server address to discover its tools.');
    globalThis.setTimeout(this.focusAddress, 0);
  }

  /** Forget the recovery address only after its own discovery has finished. */
  private applyDiscoveryStatus(status: DiscoveryStatus): void {
    if (!this.serverId && status.state !== 'checking'
      && sessionStorage.getItem('mcp-registration') === this.locator()) {
      sessionStorage.removeItem('mcp-registration');
    }
    this.phase.set(status.state);
    this.changeRef.set(status.changeRef);
    this.discoveredServerId.set(status.serverId);
    this.inventory.set(status.inventory);
    this.message.set(this.discoveryMessage(status.state, status.reason));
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
    const rawReply: unknown = await response.json();
    return z.object({ changeRef: z.string() }).parse(rawReply);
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
  protected accessLost(): void {
    this.inventory.set(undefined);
    this.changeRef.set('');
    this.locator.set('');
    this.discoveredServerId.set('');
    sessionStorage.removeItem('mcp-registration');
    this.phase.set('access');
    this.message.set('You no longer have permission. Ask an Owner or Admin.');
    globalThis.setTimeout(this.focusAccessHeading, 0);
  }

  /** Keep an uncertain registration available for a later check. */
  private setUnknown(): void {
    this.phase.set('unknown');
    this.message.set('We could not confirm the change. Check status before continuing.');
  }

  /** Wait for the status panel to render before moving focus. */
  private focusStatus = (): void => {
    globalThis.setTimeout(this.focusMcpStatus, 0);
  };

  /** Bring the registration result into keyboard focus. */
  private focusMcpStatus = (): void => {
    const heading = this.document.querySelector<HTMLElement>('#add-heading');
    heading?.focus();
  };

  /** Return focus to the address when the form is ready. */
  private focusAddress = (): void => {
    const address = this.document.querySelector<HTMLInputElement>('#remote-url');
    address?.focus();
  };

  /** Bring the access refusal into focus after the form closes. */
  private focusAccessHeading = (): void => {
    const heading = this.document.querySelector<HTMLElement>('#integration-access-heading');
    heading?.focus();
  };
}
