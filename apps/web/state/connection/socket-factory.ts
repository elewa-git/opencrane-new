/** @file Let Web tests replace the browser connection, location and retry timing. */
import { InjectionToken } from '@angular/core';

import type { PageLocation, SocketFactory } from './websocket.types';

/** Send frames only when the browser reports WebSocket.OPEN. */
export const SOCKET_OPEN = 1;

/** Connect only after the store has checked which server to use. */
function connect(url: string): WebSocket
{
  return new WebSocket(url);
}

/** Supply the browser constructor without opening a connection during injection. */
function socketFactory(): SocketFactory
{
  return connect;
}

/** Give each client a different delay after a server interruption. */
function randomSource(): () => number
{
  return Math.random;
}

/** Keep the socket on the same host as the current page. */
function pageLocation(): PageLocation
{
  return window.location;
}

/** Allow each test to provide a controlled socket instead of reaching a live server. */
export const SOCKET_FACTORY = new InjectionToken<SocketFactory>('SOCKET_FACTORY', {
  factory: socketFactory,
});

/** Let retry tests choose the precise fraction of the current wait limit. */
export const RANDOM_SOURCE = new InjectionToken<() => number>('RANDOM_SOURCE', {
  factory: randomSource,
});

/** Supply a page address without navigating the browser during a test. */
export const PAGE_LOCATION = new InjectionToken<PageLocation>('PAGE_LOCATION', {
  factory: pageLocation,
});
