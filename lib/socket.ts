import { io, Socket } from 'socket.io-client';

let socket: Socket | null = null;

export function getSocket(): Socket {
  if (!socket) {
    // Use window.location.origin for proper URL
    const isBrowser = globalThis.window !== undefined;
    const url = isBrowser ? globalThis.window.location.origin : 'http://localhost:3000';
    
    console.log('Connecting to Socket.io server at:', url);
    
    socket = io(url, {
      path: '/socket.io/',
      transports: ['polling', 'websocket'], // Try polling first, then websocket
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      reconnectionAttempts: Infinity,
      timeout: 20000,
      forceNew: true,
    });

    socket.on('connect', () => {
      console.log('✅ Socket connected successfully! ID:', socket?.id);
      // Emit a custom event that components can listen to
      if (socket) {
        socket.emit('socket:connected');
      }
    });

    socket.on('disconnect', (reason) => {
      console.log('❌ Socket disconnected:', reason);
    });

    socket.on('connect_error', (error) => {
      console.error('❌ Socket connection error:', error.message);
      console.error('Full error:', error);
    });

    socket.on('reconnect', (attemptNumber) => {
      console.log('🔄 Socket reconnected after', attemptNumber, 'attempts');
    });

    socket.on('reconnect_error', (error) => {
      console.error('❌ Socket reconnection error:', error);
    });
  }
  return socket;
}

export function disconnectSocket(): void {
  if (socket) {
    console.log('Disconnecting socket...');
    socket.removeAllListeners();
    socket.disconnect();
    socket = null;
  }
}
