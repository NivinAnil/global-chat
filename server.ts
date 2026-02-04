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
import { getMessages, addMessage, Message, ReplyTo, addActiveSession, removeActiveSession, isUserActive, getUserSession, incrementActivity, toggleReaction } from './lib/redis';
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
  // Store userId -> user info for mentions and online list
  const userIdToUserInfo = new Map<string, { name: string; socketId: string }>();

  // Rate limiting: track message timestamps per user
  const userMessageTimestamps = new Map<string, number[]>();
  const RATE_LIMIT_WINDOW = 10000; // 10 seconds
  const RATE_LIMIT_MAX = 10; // max 10 messages per window
  const MAX_MESSAGE_LENGTH = 2000; // 2000 characters
  const MAX_IMAGE_SIZE = 5 * 1024 * 1024; // 5MB in bytes (base64 is ~1.37x larger)

  function isRateLimited(oderId: string): boolean {
    const now = Date.now();
    const timestamps = userMessageTimestamps.get(oderId) || [];
    
    // Filter out old timestamps
    const recentTimestamps = timestamps.filter(t => now - t < RATE_LIMIT_WINDOW);
    userMessageTimestamps.set(oderId, recentTimestamps);
    
    if (recentTimestamps.length >= RATE_LIMIT_MAX) {
      return true;
    }
    
    // Add current timestamp
    recentTimestamps.push(now);
    userMessageTimestamps.set(oderId, recentTimestamps);
    return false;
  }

  // Get list of active users
  function getActiveUsersList(): Array<{ userId: string; name: string }> {
    return Array.from(userIdToUserInfo.entries()).map(([userId, info]) => ({
      userId,
      name: info.name
    }));
  }

  // Broadcast member count and user list to all clients
  function broadcastMemberCount() {
    const count = socketIdToUserId.size; // Only count identified users
    const users = getActiveUsersList();
    console.log('👥 Broadcasting member count:', count, 'users:', users.length);
    io.emit('members:update', { count, users });
  }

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
          userIdToUserInfo.delete(userId);
          await removeActiveSession(userId);
        }

        // Store new session
        await addActiveSession(userId, socket.id, name);
        userIdToSocketId.set(userId, socket.id);
        socketIdToUserId.set(socket.id, userId);
        userIdToUserInfo.set(userId, { name, socketId: socket.id });
        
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
        
        // Broadcast updated member count
        broadcastMemberCount();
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
    socket.on('message', async (data: { name: string; message: string; userId?: string; replyTo?: ReplyTo; imageUrl?: string }, callback?: (response: any) => void) => {
      try {
        console.log('📥 Server received message event');
        console.log('📥 From socket:', socket.id);
        
        // Allow messages with either text or image
        if (!data || !data.name || (!data.message && !data.imageUrl)) {
          console.warn('⚠️ Invalid message data received');
          socket.emit('error', { message: 'Name and message or image are required' });
          if (callback) callback({ success: false, error: 'Invalid data' });
          return;
        }

        const oderId = data.userId || (socket as any).userId;
        const userName = data.name.trim();

        // Rate limiting check
        if (oderId && isRateLimited(oderId)) {
          console.warn('⚠️ Rate limit exceeded for user:', oderId);
          socket.emit('error', { message: 'Slow down! Too many messages.' });
          if (callback) callback({ success: false, error: 'Rate limit exceeded' });
          return;
        }

        // Message length check
        if (data.message && data.message.length > MAX_MESSAGE_LENGTH) {
          console.warn('⚠️ Message too long:', data.message.length);
          socket.emit('error', { message: `Message too long. Max ${MAX_MESSAGE_LENGTH} characters.` });
          if (callback) callback({ success: false, error: 'Message too long' });
          return;
        }

        // Image size check (base64 string length)
        if (data.imageUrl && data.imageUrl.length > MAX_IMAGE_SIZE * 1.4) {
          console.warn('⚠️ Image too large');
          socket.emit('error', { message: 'Image too large. Max 5MB.' });
          if (callback) callback({ success: false, error: 'Image too large' });
          return;
        }

        // Generate avatar data
        const avatarData = getAvatarData(userName);

        // Parse mentions from message text
        const mentionedUserIds: string[] = [];
        if (data.message) {
          // Match @ followed by name (handles names with spaces)
          const mentionPattern = /@([^\s@]+(?:\s+[^\s@]+)*)/g;
          const activeUsers = getActiveUsersList();
          let match;
          
          while ((match = mentionPattern.exec(data.message)) !== null) {
            const mentionedName = match[1].trim();
            // Find exact match (case-insensitive)
            const matchedUser = activeUsers.find(u => 
              u.name.toLowerCase() === mentionedName.toLowerCase()
            );
            if (matchedUser && !mentionedUserIds.includes(matchedUser.userId)) {
              mentionedUserIds.push(matchedUser.userId);
            }
          }
        }

        const newMessage: Message = {
          id: `${Date.now()}-${Math.random()}`,
          name: userName,
          message: data.message?.trim() || '',
          timestamp: Date.now(),
          userId: oderId,
          initials: avatarData.initials,
          avatarColor: avatarData.color,
          replyTo: data.replyTo,
          imageUrl: data.imageUrl,
          mentions: mentionedUserIds.length > 0 ? mentionedUserIds : undefined,
        };

        console.log('💾 Saving message to Redis:', newMessage);
        await addMessage(newMessage);
        console.log('✅ Message saved to Redis');
        
        // Track activity and get heat level
        const heatData = await incrementActivity();
        console.log('🔥 Heat level:', heatData.level, 'count:', heatData.count);
        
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
        
        // Emit heat update to all clients
        io.emit('heat:update', heatData);
        
        // Notify mentioned users
        if (mentionedUserIds.length > 0) {
          mentionedUserIds.forEach(mentionedUserId => {
            const mentionedSocketId = userIdToSocketId.get(mentionedUserId);
            if (mentionedSocketId) {
              io.to(mentionedSocketId).emit('user:mentioned', {
                messageId: newMessage.id,
                from: userName,
                message: newMessage.message.substring(0, 50) // Preview
              });
            }
          });
        }
        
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

    // Handle reactions
    socket.on('reaction', async (data: { messageId: string; userId: string; emoji: string }, callback?: (response: any) => void) => {
      try {
        console.log('👍 Reaction received:', data);
        
        if (!data || !data.messageId || !data.userId || !data.emoji) {
          socket.emit('error', { message: 'messageId, userId, and emoji are required' });
          if (callback) callback({ success: false, error: 'Invalid data' });
          return;
        }

        const updatedMessage = await toggleReaction(data.messageId, data.userId, data.emoji);
        
        if (updatedMessage) {
          // Broadcast updated message to all clients
          io.emit('messageUpdated', updatedMessage);
          if (callback) callback({ success: true });
        } else {
          if (callback) callback({ success: false, error: 'Message not found' });
        }
      } catch (error) {
        console.error('❌ Error handling reaction:', error);
        if (callback) callback({ success: false, error: 'Server error' });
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
        userIdToUserInfo.delete(userId);
        
        // Broadcast updated member count
        broadcastMemberCount();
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
