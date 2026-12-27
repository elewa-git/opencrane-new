/** @file Bind incoming messages and interruptions to one visit to direct chat. */

import type { ServerMessage } from '@opencrane/protocol-connection-socket/types';
import type { WebSocketStore } from '../../../connection/websocket.store';

/** Listen for messages, access loss and disconnects until the page releases this visit. */
export function listenToDirectChat(
  socket: WebSocketStore,
  receive: (message: ServerMessage) => void,
  accessChanged: () => void,
  connectionClosed: () => void,
): () => void
{
  const messages = socket.received.subscribe(receive);
  const access = socket.accessLost.subscribe(accessChanged);
  const closed = socket.connectionClosed.subscribe(connectionClosed);

  /** Release all listeners before the page disconnects the socket. */
  function stopListening(): void
  {
    messages.unsubscribe();
    access.unsubscribe();
    closed.unsubscribe();
  }

  return stopListening;
}
