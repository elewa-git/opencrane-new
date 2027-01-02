/** @file Close a browser's open sockets as soon as its session signs out. */
import { sha256Hex as cookieDigest } from '@opencrane/events-digest';
import type { Server } from 'node:http';
import type { WebSocket } from 'ws';

const servers = new WeakMap<Server, Map<string, Set<WebSocket>>>();

/** Remember an open socket by a digest of its session cookie until the socket closes. */
export function trackSessionSocket(server: Server, cookie: string, socket: WebSocket): void {
  let sessions = servers.get(server);
  if (!sessions) {
    sessions = new Map();
    servers.set(server, sessions);
  }
  const digest = cookieDigest(cookie);
  let sockets = sessions.get(digest);
  if (!sockets) {
    sockets = new Set();
    sessions.set(digest, sockets);
  }
  const activeSessions = sessions;
  const activeSockets = sockets;
  activeSockets.add(socket);
  function remove(): void {
    activeSockets.delete(socket);
    if (activeSockets.size === 0) activeSessions.delete(digest);
  }
  socket.once('close', remove);
}

/** Stop live updates in every tab that shares the session being signed out. */
export function closeSessionSockets(server: Server, cookie: string): void {
  const sessions = servers.get(server);
  const digest = cookieDigest(cookie);
  const sockets = sessions?.get(digest);
  if (!sockets) return;
  for (const socket of sockets) {
    // Stop delivery synchronously, before the browser receives the close event.
    socket.close(1008, 'signed out');
  }
}
