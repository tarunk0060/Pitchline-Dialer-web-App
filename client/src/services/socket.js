import { io } from 'socket.io-client';
import { getAccessToken } from './api';

let socket = null;

export function connectSocket() {
  if (socket) return socket;
  socket = io(import.meta.env.VITE_SOCKET_URL || undefined, {
    path: '/socket.io', transports: ['websocket', 'polling'],
    auth: (cb) => cb({ token: getAccessToken() }), reconnectionDelayMax: 10000,
  });
  return socket;
}
export function getSocket() { return socket; }
export function disconnectSocket() { if (socket) { socket.disconnect(); socket = null; } }
