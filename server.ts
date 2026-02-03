import { config } from 'dotenv';
import { resolve } from 'path';

// Load environment variables from .env.local
const envResult = config({ path: resolve(process.cwd(), '.env.local') });
if (envResult.error) {
  console.warn('Warning: Could not load .env.local file:', envResult.error.message);
} else {
  console.log('✅ Environment variables loaded from .env.local');
}

// Verify Redis credentials are loaded
if (!process.env.UPSTASH_REDIS_REST_URL || !process.env.UPSTASH_REDIS_REST_TOKEN) {
  console.warn('⚠️  Warning: UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN not found in environment variables');
  console.warn('   Make sure .env.local exists with these variables');
} else {
  console.log('✅ Redis credentials found in environment');
}

import { createServer } from 'http';
import { parse } from 'url';
import next from 'next';
import { Server } from 'socket.io';
import { getMessages, addMessage, Message, addActiveSession, removeActiveSession, isUserActive, getUserSession } from './lib/redis';
import { getAvatarData } from './lib/avatar';

const dev = process.env.NODE_ENV !== 'production';
const hostname = process.env.HOSTNAME || '0.0.0.0'; // Use 0.0.0.0 for cloud deployments
const port = parseInt(process.env.PORT || '3000', 10);

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

app.prepare().then(() => {
  // Create HTTP server without a default handler
  const httpServer = createServer();
  
  // Attach Socket.io FIRST - it will handle /socket.io/ routes
  const io = new Server(httpServer, {
    path: '/socket.io/',
    cors: {
      origin: '*',
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['polling', 'websocket'],
    allowEIO3: true,
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  console.log('Socket.io server initialized on path: /socket.io/');

  // Now handle all other requests with Next.js
  // Socket.io routes will be handled by Socket.io before this runs
  httpServer.on('request', async (req, res) => {
    try {
      // Skip Socket.io routes - they're already handled by Socket.io
      if (req.url && (req.url.startsWith('/socket.io/') || req.url.startsWith('/socket.io?'))) {
        // Socket.io already handled this, or will handle it
        // Don't process it with Next.js
        return;
      }
      
      // Handle all other requests with Next.js
      const parsedUrl = parse(req.url || '', true);
      await handle(req, res, parsedUrl);
    } catch (err) {
      console.error('Error occurred handling', req.url, err);
      if (!res.headersSent) {
        res.statusCode = 500;
        res.end('internal server error');
      }
    }
  });

  // Make io available to API routes
  (httpServer as any).io = io;

  // Store userId -> socketId mapping in memory for quick access
  const userIdToSocketId = new Map<string, string>();
  const socketIdToUserId = new Map<string, string>();

  io.on('connection', async (socket) => {
    console.log('Client connected:', socket.id);
    console.log('Total connected clients:', io.sockets.sockets.size);

    // Handle user identification
    socket.on('identify', async (data: { userId: string; name: string }) => {
      try {
        const { userId, name } = data;
        
        if (!userId || !name) {
          console.warn('⚠️ Invalid identify data:', data);
          socket.emit('error', { message: 'userId and name are required' });
          return;
        }

        console.log('🔐 User identifying:', userId, name);

        // Check if user already has an active session
        const existingSession = await getUserSession(userId);
        if (existingSession) {
          const oldSocketId = existingSession.socketId;
          console.log('⚠️ User already has active session:', oldSocketId);
          
          // Disconnect the old socket
          const oldSocket = io.sockets.sockets.get(oldSocketId);
          if (oldSocket) {
            console.log('🔌 Disconnecting old socket:', oldSocketId);
            oldSocket.emit('session:terminated', { reason: 'New session from another device/tab' });
            oldSocket.disconnect(true);
          }
          
          // Clean up old session mapping
          userIdToSocketId.delete(userId);
          socketIdToUserId.delete(oldSocketId);
          await removeActiveSession(userId);
        }

        // Store new session
        await addActiveSession(userId, socket.id, name);
        userIdToSocketId.set(userId, socket.id);
        socketIdToUserId.set(socket.id, userId);
        
        // Store user info on socket for later use
        (socket as any).userId = userId;
        (socket as any).userName = name;

        console.log('✅ User session established:', userId, '->', socket.id);

        // Send existing messages to new client
        setTimeout(async () => {
          try {
            const messages = await getMessages();
            console.log('📤 Sending', messages.length, 'existing messages to client:', socket.id);
            
            if (messages.length > 0) {
              console.log('📤 First message:', messages[0]);
              console.log('📤 Last message:', messages[messages.length - 1]);
              socket.emit('messages', messages);
              console.log('✅ Messages event emitted to client:', socket.id);
            } else {
              console.log('📭 No messages to send, sending empty array');
              socket.emit('messages', []);
            }
          } catch (error) {
            console.error('❌ Error fetching messages:', error);
            socket.emit('messages', []);
          }
        }, 100); // Small delay to ensure listeners are set up

        socket.emit('identified', { success: true });
      } catch (error) {
        console.error('❌ Error handling identify:', error);
        socket.emit('error', { message: 'Failed to identify user' });
      }
    });

    // Wait a moment to ensure client has set up listeners
    // Then send existing messages to new client (fallback if identify not called)
    setTimeout(async () => {
      const userId = socketIdToUserId.get(socket.id);
      if (!userId) {
        // User hasn't identified yet, send messages anyway
        try {
          const messages = await getMessages();
          console.log('📤 Sending', messages.length, 'existing messages to client (no userId):', socket.id);
          
          if (messages.length > 0) {
            socket.emit('messages', messages);
          } else {
            socket.emit('messages', []);
          }
        } catch (error) {
          console.error('❌ Error fetching messages:', error);
          socket.emit('messages', []);
        }
      }
    }, 200); // Slightly longer delay for fallback

    // Handle new message
    socket.on('message', async (data: { name: string; message: string; userId?: string }, callback?: (response: any) => void) => {
      try {
        console.log('📥 Server received message event:', data);
        console.log('📥 From socket:', socket.id);
        
        if (!data || !data.name || !data.message) {
          console.warn('⚠️ Invalid message data received:', data);
          socket.emit('error', { message: 'Name and message are required' });
          if (callback) callback({ success: false, error: 'Invalid data' });
          return;
        }

        const userId = data.userId || (socket as any).userId;
        const userName = data.name.trim();
        
        // Generate avatar data
        const avatarData = getAvatarData(userName);

        const newMessage: Message = {
          id: `${Date.now()}-${Math.random()}`,
          name: userName,
          message: data.message.trim(),
          timestamp: Date.now(),
          userId: userId,
          initials: avatarData.initials,
          avatarColor: avatarData.color,
        };

        console.log('💾 Saving message to Redis:', newMessage);
        await addMessage(newMessage);
        console.log('✅ Message saved to Redis');
        
        // Broadcast to all clients (including the sender)
        const connectedClients = io.sockets.sockets.size;
        console.log('📢 Broadcasting message to all clients. Connected clients:', connectedClients);
        console.log('📢 Message to broadcast:', JSON.stringify(newMessage, null, 2));
        
        // List all connected socket IDs for debugging
        const socketIds = Array.from(io.sockets.sockets.keys());
        console.log('📢 Connected socket IDs:', socketIds);
        
        // Broadcast to all clients
        io.emit('newMessage', newMessage);
        console.log('✅ Message broadcasted successfully via io.emit to', connectedClients, 'clients');
        
        // Also try broadcasting to default namespace explicitly
        io.sockets.emit('newMessage', newMessage);
        console.log('✅ Also broadcasted via io.sockets.emit');
        
        if (callback) {
          callback({ success: true, messageId: newMessage.id });
        }
      } catch (error) {
        console.error('❌ Error processing message:', error);
        socket.emit('error', { message: 'Failed to save message' });
        if (callback) {
          callback({ success: false, error: 'Server error' });
        }
      }
    });

    socket.on('disconnect', async (reason) => {
      console.log('Client disconnected:', socket.id, reason);
      
      // Clean up session
      const userId = socketIdToUserId.get(socket.id);
      if (userId) {
        console.log('🧹 Cleaning up session for user:', userId);
        await removeActiveSession(userId);
        userIdToSocketId.delete(userId);
        socketIdToUserId.delete(socket.id);
      }
    });

    socket.on('error', (error) => {
      console.error('Socket error:', error);
    });
  });

  io.engine.on('connection_error', (err) => {
    console.error('Socket.io connection error:', err);
  });

  httpServer.listen(port, (err?: Error) => {
    if (err) throw err;
    console.log(`> Ready on http://${hostname}:${port}`);
  });
});
