import { approvalPageSchema } from '@opencrane/protocol-tools-approvals';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { SOCKET_FACTORY } from '../../../../state/connection/socket-factory';
import type { SocketLike } from '../../../../state/connection/websocket.types';
import { fixtureElement } from '../../fixture-element';
import { WorkspaceComponent } from '../../../../src/app/features/conversations/workspace/workspace.component';

/** Return a checked approval list for scenarios without a pending decision. */
export function emptyApprovalPage(): Response
{
  const page = approvalPageSchema.parse({ cards: [], csrf: 'fixture' });
  return Response.json(page);
}

function createSocket(): SocketLike {
  return {
    readyState: 1,
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
    send: vi.fn(),
    close: vi.fn(),
  };
}

export async function mountWorkspaceFixture(fetchWorkspace: typeof fetch) {
  const fetchSpy = vi.spyOn(globalThis, 'fetch');
  fetchSpy.mockImplementation(fetchWorkspace);
  const state = {};
  history.replaceState(state, '', '/workspace?conversation=chat');
  const provider = { provide: SOCKET_FACTORY, useValue: createSocket };
  const configuration = { providers: [provider] };
  TestBed.configureTestingModule(configuration);
  const fixture = TestBed.createComponent(WorkspaceComponent);
  await fixture.whenStable();
  fixture.detectChanges();
  const root = fixtureElement(fixture);
  return { fixture, root };
}
