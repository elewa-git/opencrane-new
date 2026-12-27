/** @file Keep the active WebSocket connected and deliver checked messages to Web stores. */

import { Injectable, type OnDestroy, computed, inject, signal } from '@angular/core';
import { Subject } from 'rxjs';
import {
  serverMessageSchema,
} from '@opencrane/protocol-connection-socket';
import type { ClientMessage, ServerMessage } from '@opencrane/protocol-connection-socket/types';
import { privateReplySchema } from '@opencrane/protocol-chat-feed';
import { BrowserSessionStore } from '../identity/browser-session.store';
import { isPrivateFrame } from './private-frame';
import { PAGE_LOCATION, RANDOM_SOURCE, SOCKET_FACTORY, SOCKET_OPEN } from './socket-factory';
import {
  ConnectionState, type PageLocation, type PrivateFrame, type SocketLike, type SocketMessage,
} from './websocket.types';

/** Start each new connection with at most half a second of delay after a drop. */
const firstRetryLimitMs = 500;
/** Limit retry delays even when the server stays unavailable. */
const longestRetryMs = 30_000;
/** Keep a short history of public messages for readers joining an open connection. */
const historyLimit = 20;
/** Tell the server this tab closed its own connection. */
const normalClose = 1000;
/** Clear protected messages and stop retrying after a policy refusal. */
const policyViolation = 1008;
/** Report malformed traffic without logging its contents. */
const invalidFrameWarning = '[websocket] received a message that was not valid JSON';

/** Match the browser's HTTPS scheme before requesting an encrypted socket. */
const securePage = 'https:';
/** Keep socket traffic encrypted on secure pages. */
const secureSocket = 'wss';
/** Reach the same server over HTTP during local development. */
const plainSocket = 'ws';

/** Use the page's host, with wss for HTTPS pages and ws for HTTP pages. */
function socketUrlFor(location: PageLocation): string
{
  const scheme = location.protocol === securePage ? secureSocket : plainSocket;
  return `${scheme}://${location.host}/ws`;
}

/** Report connection changes and discard private messages after delivery. */
@Injectable({ providedIn: 'root' })
export class WebSocketStore implements OnDestroy
{
  private readonly session = inject(BrowserSessionStore);
  private readonly sessionSubscription = this.session.signedOut.subscribe(this.endSession.bind(this));
  private readonly createSocket = inject(SOCKET_FACTORY);
  private readonly random = inject(RANDOM_SOURCE);
  private readonly pageLocation = inject(PAGE_LOCATION);

  private socket: SocketLike | undefined;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private reconnectAttempt = 0;
  private userClosed = false;

  private readonly stateSignal = signal<ConnectionState>(ConnectionState.Idle);
  private readonly historySignal = signal<ServerMessage[]>([]);
  private readonly lastMessageSignal = signal<ServerMessage | undefined>(undefined);
  private readonly incoming = new Subject<ServerMessage>();
  private readonly privateFrames = new Subject<PrivateFrame>();
  /** Deliver only to current listeners; never retain private frames for later readers. */
  readonly privateReceived = this.privateFrames.asObservable();
  private readonly policyClose = new Subject<void>();
  private readonly connectionClose = new Subject<void>();
  /** Include each checked message, even when several arrive in one render. */
  readonly received = this.incoming.asObservable();
  /** A policy close can arrive without a refusal message. Clear open chats at once. */
  readonly accessLost = this.policyClose.asObservable();
  /** Cancel work tied to a closed socket before another request can start. */
  readonly connectionClosed = this.connectionClose.asObservable();

  /** The current connection state, for a status indicator. */
  readonly state = this.stateSignal.asReadonly();
  /** The most recent messages, in the order they arrived. */
  readonly messages = this.historySignal.asReadonly();
  /** The most recently received message, if any. */
  readonly lastMessage = this.lastMessageSignal.asReadonly();
  /** True only once the socket is actually open. */
  readonly isConnected = computed(this.isOpen.bind(this));

  /** Use the socket state to tell pages when it is safe to send. */
  private isOpen(): boolean
  {
    return this.stateSignal() === ConnectionState.Open;
  }

  /**
   * Opens the socket. Safe to call again at any time: while idle, while
   * connected (the old socket is closed first), or after {@link disconnect}.
   */
  connect(url: string = socketUrlFor(this.pageLocation)): void
  {
    if (!this.session.isActive())
      return;
    this.userClosed = false;
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.closeSocket('reconnecting');
    this.open(url);
  }

  /** Closes the socket and stops any pending reconnect. */
  disconnect(): void
  {
    this.userClosed = true;
    this.clearReconnectTimer();
    this.reconnectAttempt = 0;
    this.closeSocket('client closed');
    this.clearMessages();
    this.stateSignal.set(ConnectionState.Closed);
  }

  /** Drops messages kept for subscribers that join later. */
  clearMessages(): void
  {
    this.historySignal.set([]);
    this.lastMessageSignal.set(undefined);
  }

  /** Sends a typed message. Returns false without throwing if the socket is not open. */
  send(message: ClientMessage): boolean
  {
    if (!this.socket || this.socket.readyState !== SOCKET_OPEN)
    {
      return false;
    }
    this.socket.send(JSON.stringify(message));
    return true;
  }

  /** Stop the socket and release the sign-out listener when this owner leaves. */
  ngOnDestroy(): void
  {
    this.sessionSubscription.unsubscribe();
    this.disconnect();
  }

  /** Discard saved messages and prevent another connection after sign-out. */
  private endSession(): void
  {
    this.disconnect();
    this.policyClose.next();
  }

  /** Detach every handler before closing so an old socket cannot reconnect. */
  private closeSocket(reason: string): void
  {
    const socket = this.socket;
    this.socket = undefined;
    if (socket)
    {
      this.connectionClose.next();
      socket.onopen = null;
      socket.onclose = null;
      socket.onerror = null;
      socket.onmessage = null;
      socket.close(normalClose, reason);
    }
  }

  /** Bind each handler to the socket that created it and ignore messages after replacement. */
  private open(url: string): void
  {
    const state = this.reconnectAttempt > 0 ? ConnectionState.Reconnecting : ConnectionState.Connecting;
    this.stateSignal.set(state);
    const socket = this.createSocket(url);
    this.socket = socket;

    socket.onopen = this.opened.bind(this, socket);
    socket.onmessage = this.receivedFrame.bind(this, socket);
    socket.onerror = this.reportError.bind(this, socket);
    socket.onclose = this.closed.bind(this, socket, url);
  }

  /** Reset the backoff only when the current socket opens. */
  private opened(socket: SocketLike): void
  {
    if (this.socket !== socket)
    {
      return;
    }
    this.reconnectAttempt = 0;
    this.stateSignal.set(ConnectionState.Open);
  }

  /** Read frames from the active socket and discard any sent by a replaced socket. */
  private receivedFrame(socket: SocketLike, event: SocketMessage): void
  {
    if (this.socket !== socket)
    {
      return;
    }
    if (typeof event.data !== 'string')
    {
      console.warn(invalidFrameWarning);
      return;
    }
    this.handleRawMessage(event.data);
  }

  /** Log the failure and leave reconnection to the close handler. */
  private reportError(socket: SocketLike): void
  {
    if (this.socket !== socket)
    {
      return;
    }
    // The socket fires close after error, and that handler schedules retries.
    // Log the error here without scheduling another retry.
    console.warn('[websocket] connection error');
  }

  /** End delivery before handling refusal or scheduling a retry. */
  private closed(socket: SocketLike, url: string, event: CloseEvent): void
  {
    if (this.socket !== socket)
    {
      return;
    }
    this.socket = undefined;
    this.connectionClose.next();
    if (this.userClosed)
    {
      this.stateSignal.set(ConnectionState.Closed);
      return;
    }
    if (event.code === policyViolation)
    {
      this.clearMessages();
      this.stateSignal.set(ConnectionState.Closed);
      this.policyClose.next();
      return;
    }
    this.scheduleReconnect(url);
  }

  /** Allow a dropped connection to retry only while this session is still active. */
  private scheduleReconnect(url: string): void
  {
    this.stateSignal.set(ConnectionState.Reconnecting);
    const delay = this.nextDelay();
    this.reconnectAttempt += 1;
    this.clearReconnectTimer();
    this.reconnectTimer = setTimeout(this.retry.bind(this, url), delay);
  }

  /** Honour a disconnect that arrived while this retry waited. */
  private retry(url: string): void
  {
    if (!this.userClosed)
      this.open(url);
  }

  /** Vary the increasing delay so clients do not reconnect together. */
  private nextDelay(): number
  {
    const cap = Math.min(longestRetryMs, firstRetryLimitMs * 2 ** this.reconnectAttempt);
    return Math.round(this.random() * cap);
  }

  /** Cancel a pending connection before opening another socket. */
  private clearReconnectTimer(): void
  {
    if (this.reconnectTimer !== undefined)
    {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = undefined;
    }
  }

  /** Admit only recognised protocol frames and keep malformed input out of the logs. */
  private handleRawMessage(raw: string): void
  {
    let message: ReturnType<typeof serverMessageSchema.safeParse>;
    try {
      message = serverMessageSchema.safeParse(JSON.parse(raw));
    } catch (failure) {
      if (!(failure instanceof SyntaxError))
        throw failure;
      console.warn(invalidFrameWarning);
      return;
    }
    if (!message.success)
    {
      console.warn('[websocket] received a message that did not match the known protocol');
      return;
    }
    this.pushMessage(message.data);
  }

  /** Deliver private output only to current listeners and never save it in message history. */
  private pushMessage(message: ServerMessage): void
  {
    if (isPrivateFrame(message))
    {
      // Keep withdrawal immediate even while new reply text is blocked.
      if (message.type === privateReplySchema.shape.type.value && !this.session.acceptsPrivateFrames())
        return;
      this.privateFrames.next(message);
      return;
    }
    this.lastMessageSignal.set(message);
    /** Keep only the latest public messages after every delivery. */
    function remember(history: ServerMessage[]): ServerMessage[]
    {
      const updated = [...history, message];
      return updated.slice(-historyLimit);
    }
    this.historySignal.update(remember);
    // Store first so an access-loss subscriber can synchronously clear this event too.
    this.incoming.next(message);
  }
}
