import { connect } from 'node:net';
import { Duplex } from 'node:stream';
import type { Connection } from '../src/gateways/clamd';

/** What `cloudflare:sockets` gives a Worker, for tests that run in Node. */
export function tcp(port: number): Connection {
  const socket = connect(port, '127.0.0.1');
  socket.on('error', () => undefined);
  const { readable, writable } = Duplex.toWeb(socket) as unknown as Connection;
  return { readable, writable, close: async () => void socket.destroy() };
}
