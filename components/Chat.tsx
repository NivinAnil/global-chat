'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { getSocket } from '@/lib/socket';
import type { Socket } from 'socket.io-client';
import { getAvatarData } from '@/lib/avatar';

interface Message {
  id: string;
  name: string;
  message: string;
  timestamp: number;
  userId?: string;
  initials?: string;
  avatarColor?: string;
}

interface UserData {
  id: string;
  name: string;
  joinedAt: number;
}

const USER_STORAGE_KEY = 'chat:user';

export default function Chat() {
  const [name, setName] = useState('');
  const [nameSet, setNameSet] = useState(false);
  const [userId, setUserId] = useState<string>('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [inputMessage, setInputMessage] = useState('');
  const [socket, setSocket] = useState<Socket | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Load user from localStorage on mount
  useEffect(() => {
    try {
      const savedUser = localStorage.getItem(USER_STORAGE_KEY);
      if (savedUser) {
        const userData: UserData = JSON.parse(savedUser);
        console.log('📦 Loaded user from localStorage:', userData);
        setName(userData.name);
        setUserId(userData.id);
        setNameSet(true);
      }
    } catch (error) {
      console.error('Error loading user from localStorage:', error);
    }
  }, []);

  const setupSocketListeners = useCallback((socketInstance: Socket) => {
    console.log('Setting up socket listeners, connected:', socketInstance.connected);

    // Check initial connection state FIRST
    if (socketInstance.connected) {
      console.log('Socket already connected, setting state to true');
      setIsConnected(true);
    }

    // Set up messages listener FIRST (before removing others)
    // This ensures we catch messages sent immediately after connection
    if (!socketInstance.hasListeners('messages')) {
      console.log('📥 Setting up messages listener');
    }

    // Remove existing listeners to avoid duplicates
    socketInstance.off('newMessage');
    socketInstance.off('error');
    socketInstance.off('connect');
    socketInstance.off('disconnect');
    socketInstance.off('socket:connected');

    // Note: We DON'T remove 'messages' listener - we need it for initial load

    const handleConnect = () => {
      console.log('✅ Connected in component!');
      setIsConnected(true);
    };

    socketInstance.on('connect', handleConnect);

    // Also listen for the custom connected event
    socketInstance.on('socket:connected', handleConnect);

    // Check if already connected (might have connected before listener was set)
    if (socketInstance.connected) {
      console.log('Socket already connected when setting up listeners');
      setIsConnected(true);
    } else {
      // Also check connection state after a short delay
      // Sometimes the connection happens right after listeners are set up
      setTimeout(() => {
        if (socketInstance.connected && !isConnected) {
          console.log('Socket connected detected via setTimeout check');
          setIsConnected(true);
        }
      }, 100);
    }

    socketInstance.on('disconnect', () => {
      console.log('❌ Disconnected in component');
      setIsConnected(false);
    });

    // Set up messages listener - this receives initial messages when connecting
    // Make sure it's set up early to catch messages sent immediately after connection
    if (!socketInstance.hasListeners('messages')) {
      console.log('📥 Setting up messages listener (not already set up)');
    }

    socketInstance.on('messages', (msgs: Message[]) => {
      console.log('📨 Received messages event:', msgs.length, 'messages');
      console.log('📨 Messages data:', JSON.stringify(msgs, null, 2));

      if (Array.isArray(msgs)) {
        if (msgs.length > 0) {
          // Validate messages before setting
          const validMessages = msgs.filter((msg): msg is Message => {
            const isValid = !!(msg?.id && msg?.name && msg?.message && msg?.timestamp);
            if (!isValid) {
              console.warn('⚠️ Filtering out invalid message:', msg);
            }
            return isValid;
          });

          if (validMessages.length > 0) {
            console.log('✅ Setting', validMessages.length, 'valid messages (replacing all existing)');
            // Replace all messages - these are the complete list from server
            setMessages(validMessages);
          } else {
            console.warn('⚠️ No valid messages after filtering');
            // Don't clear - keep existing messages if any
          }
        } else {
          console.log('📭 Received empty messages array');
          // Only clear if we don't have any messages yet (new user)
          // If we already have messages, this might be a timing issue
          setMessages((prev) => {
            if (prev.length === 0) {
              console.log('Clearing empty state');
              return [];
            } else {
              console.log('⚠️ Received empty array but have', prev.length, 'existing messages. Keeping them.');
              return prev;
            }
          });
        }
      } else {
        console.warn('⚠️ Messages is not an array:', typeof msgs, msgs);
        // Don't clear existing messages on invalid data
      }
    });

    const handleNewMessage = (msg: Message) => {
      console.log('📩 Received newMessage event:', msg);
      console.log('📩 Message details:', JSON.stringify(msg, null, 2));

      if (msg?.id && msg?.message) {
        setMessages((prev) => {
          // Check if this is the same message we sent optimistically
          // Match by name, message content, and timestamp (within 2 seconds)
          const optimisticIndex = prev.findIndex(m =>
            m.id.startsWith('temp-') &&
            m.name === msg.name &&
            m.message === msg.message &&
            Math.abs(m.timestamp - msg.timestamp) < 2000
          );

          if (optimisticIndex !== -1) {
            console.log('🔄 Replacing optimistic message with real one:', msg.id);
            // Replace the optimistic message with the real one
            const updated = [...prev];
            updated[optimisticIndex] = msg;
            return updated;
          }

          // Check if message already exists (avoid duplicates)
          const exists = prev.some(m => m.id === msg.id);
          if (exists) {
            console.log('⚠️ Message already exists, skipping:', msg.id);
            return prev;
          }

          console.log('➕ Adding new message to state. Previous count:', prev.length);
          const updated = [...prev, msg];
          console.log('✅ Updated messages count:', updated.length);
          return updated;
        });
      } else {
        console.warn('⚠️ Invalid message format:', msg);
      }
    };

    socketInstance.on('newMessage', handleNewMessage);

    // Also listen on the default namespace as fallback
    socketInstance.onAny((eventName, ...args) => {
      console.log('🔔 Received event via onAny:', eventName, args);
      if (eventName === 'newMessage') {
        console.log('📩 Received newMessage via onAny fallback:', args);
        if (args[0]) {
          handleNewMessage(args[0] as Message);
        }
      }
    });

    // Verify listener is set up
    console.log('✅ newMessage listener registered. Active listeners:', socketInstance.listeners('newMessage').length);

    socketInstance.on('error', (error: { message: string }) => {
      console.error('Socket error in component:', error);
    });
  }, []);

  useEffect(() => {
    if (nameSet && !socket && userId && name) {
      console.log('Setting up socket connection...');
      const socketInstance = getSocket();
      setSocket(socketInstance);

      // Set up listeners FIRST, before connection completes
      // This ensures we catch the initial 'messages' event
      setupSocketListeners(socketInstance);

      // Identify user when socket connects
      const handleIdentify = () => {
        if (socketInstance.connected && userId && name) {
          console.log('🔐 Identifying user:', userId, name);
          socketInstance.emit('identify', { userId, name });
        }
      };

      if (socketInstance.connected) {
        handleIdentify();
      } else {
        socketInstance.once('connect', handleIdentify);
      }

      // Listen for session termination
      socketInstance.on('session:terminated', (data: { reason: string }) => {
        console.warn('⚠️ Session terminated:', data.reason);
        alert(`Your session was terminated: ${data.reason}`);
        socketInstance.disconnect();
        setSocket(null);
        setIsConnected(false);
      });

      // Set up a one-time listener for initial messages as backup
      // This ensures we catch messages even if they arrive very early
      const initialMessagesHandler = (msgs: Message[]) => {
        console.log('📨 Initial messages received (one-time backup handler):', msgs.length);
        if (Array.isArray(msgs) && msgs.length > 0) {
          const validMessages = msgs.filter((msg): msg is Message => {
            return !!(msg?.id && msg?.name && msg?.message && msg?.timestamp);
          });
          if (validMessages.length > 0) {
            console.log('✅ Backup handler: Setting initial', validMessages.length, 'messages');
            setMessages(validMessages);
          }
        }
      };

      // Use once() so it only fires once, then the regular listener takes over
      socketInstance.once('messages', initialMessagesHandler);

      // Check connection state immediately and periodically
      if (socketInstance.connected) {
        console.log('Socket connected immediately');
        setIsConnected(true);
      } else {
        // Check periodically until connected (max 10 seconds)
        let attempts = 0;
        const maxAttempts = 100; // 10 seconds at 100ms intervals
        const checkConnection = setInterval(() => {
          attempts++;
          if (socketInstance.connected) {
            console.log('Socket connected detected via polling (attempt', attempts, ')');
            setIsConnected(true);
            clearInterval(checkConnection);
          } else if (attempts >= maxAttempts) {
            console.warn('Connection check timeout after', attempts, 'attempts');
            clearInterval(checkConnection);
          }
        }, 100);

        return () => {
          clearInterval(checkConnection);
          // Clean up listeners (but keep 'messages' listener)
          if (socketInstance) {
            console.log('Cleaning up socket listeners (keeping messages listener)');
            // Don't remove 'messages' - we need it for initial load and when users join
            socketInstance.off('newMessage');
            socketInstance.off('error');
            socketInstance.off('connect');
            socketInstance.off('disconnect');
          }
        };
      }

      return () => {
        // Clean up listeners (but keep 'messages' listener)
        if (socketInstance) {
          console.log('Cleaning up socket listeners (keeping messages listener)');
          // Don't remove 'messages' - we need it for initial load and when users join
          socketInstance.off('newMessage');
          socketInstance.off('error');
          socketInstance.off('connect');
          socketInstance.off('disconnect');
          socketInstance.off('socket:connected');
        }
      };
    }
  }, [nameSet, socket, setupSocketListeners, userId, name]);

  useEffect(() => {
    console.log('💬 Messages state updated:', messages.length, 'messages');
    if (messages.length > 0) {
      console.log('Message details:', messages);
    }
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSetName = (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim()) {
      // Generate or use existing userId
      let newUserId = userId;
      if (!newUserId) {
        // Generate a unique user ID
        newUserId = `user-${Date.now()}-${Math.random().toString(36).substring(2, 11)}`;
        setUserId(newUserId);
      }

      // Save user to localStorage
      const userData: UserData = {
        id: newUserId,
        name: name.trim(),
        joinedAt: Date.now(),
      };

      try {
        localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(userData));
        console.log('💾 Saved user to localStorage:', userData);
      } catch (error) {
        console.error('Error saving user to localStorage:', error);
      }

      setNameSet(true);
    }
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (inputMessage.trim() && socket && userId) {
      const avatarData = getAvatarData(name);
      const messageData = {
        name,
        message: inputMessage.trim(),
        userId,
      };

      console.log('📤 Sending message:', messageData);
      console.log('Socket connected:', socket.connected);
      console.log('Socket ID:', socket.id);

      // Send the message
      socket.emit('message', messageData, (response: any) => {
        console.log('📬 Message send acknowledgment:', response);
      });

      const messageText = inputMessage.trim();
      setInputMessage('');

      // Add optimistic update (show message immediately)
      // Use a unique temp ID that we can identify later
      const tempId = `temp-${Date.now()}-${Math.random()}`;
      const optimisticMessage: Message = {
        id: tempId,
        name,
        message: messageText,
        timestamp: Date.now(),
        userId,
        initials: avatarData.initials,
        avatarColor: avatarData.color,
      };

      console.log('✨ Adding optimistic message:', optimisticMessage);
      setMessages((prev) => [...prev, optimisticMessage]);
    } else {
      console.warn('⚠️ Cannot send: no socket, no userId, or empty message');
      console.log('Socket:', socket);
      console.log('UserId:', userId);
      console.log('Input message:', inputMessage);
    }
  };

  if (!nameSet) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-500 via-purple-500 to-pink-500 p-4">
        <div className="bg-white rounded-2xl shadow-2xl p-8 w-full max-w-md transform transition-all">
          <div className="text-center mb-6">
            <h1 className="text-4xl font-bold mb-2 bg-gradient-to-r from-blue-600 to-purple-600 bg-clip-text text-transparent">
              Welcome to Chat
            </h1>
            <p className="text-gray-600 text-sm">Enter your name to start chatting</p>
          </div>
          <form onSubmit={handleSetName} className="space-y-5">
            <div>
              <label htmlFor="name" className="block text-sm font-semibold text-gray-700 mb-2">
                Your Name
              </label>
              <input
                id="name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your name"
                className="w-full px-4 py-3 border-2 border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all placeholder:text-gray-400"
                autoFocus
              />
            </div>
            <button
              type="submit"
              disabled={!name.trim()}
              className="w-full bg-gradient-to-r from-blue-600 to-purple-600 text-white py-3 rounded-xl font-semibold hover:from-blue-700 hover:to-purple-700 transition-all duration-200 shadow-lg hover:shadow-xl disabled:opacity-50 disabled:cursor-not-allowed transform hover:scale-[1.02]"
            >
              Start Chatting
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-br from-blue-500 via-purple-500 to-pink-500">
      <div className="bg-white/20 backdrop-blur-md border-b border-white/30 p-4 shadow-lg">
        <div className="max-w-4xl mx-auto flex justify-between items-center">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold text-white drop-shadow-lg">💬 Chat Room</h1>
            <div className={`flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold ${isConnected
              ? 'bg-green-500/80 text-white'
              : 'bg-red-500/80 text-white'
              }`}>
              <span className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-200' : 'bg-red-200 animate-pulse'
                }`}></span>
              {isConnected ? 'Connected' : 'Connecting...'}
            </div>
          </div>
          <div className="bg-white/20 backdrop-blur-sm px-4 py-2 rounded-full">
            <span className="text-sm text-white opacity-90">You are: </span>
            <span className="font-semibold text-white">{name}</span>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-hidden max-w-4xl w-full mx-auto my-4 px-4">
        <div className="bg-white rounded-2xl shadow-2xl h-full flex flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto p-6 space-y-4 scroll-smooth">
            {/* Debug: Show messages count */}
            {process.env.NODE_ENV === 'development' && (
              <div className="text-xs text-gray-400 mb-2">
                Debug: {messages.length} message(s) in state
              </div>
            )}
            {messages.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-full text-center">
                <div className="text-6xl mb-4">👋</div>
                <div className="text-gray-500 text-lg font-medium">
                  No messages yet
                </div>
                <div className="text-gray-400 text-sm mt-2">
                  Start the conversation!
                </div>
              </div>
            ) : (
              messages.map((msg) => {
                const isOwnMessage = msg.name === name || msg.userId === userId;
                const avatarData = msg.initials && msg.avatarColor
                  ? { initials: msg.initials, color: msg.avatarColor }
                  : getAvatarData(msg.name);

                return (
                  <div
                    key={msg.id}
                    className={`flex ${isOwnMessage ? 'justify-end' : 'justify-start'
                      } animate-fade-in items-end gap-2`}
                  >
                    {!isOwnMessage && (
                      <div
                        className="flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-white font-semibold text-sm shadow-md"
                        style={{ backgroundColor: avatarData.color }}
                        title={msg.name}
                      >
                        {avatarData.initials}
                      </div>
                    )}
                    <div
                      className={`max-w-xs lg:max-w-md px-4 py-3 rounded-2xl shadow-md ${isOwnMessage
                        ? 'bg-gradient-to-br from-blue-600 to-blue-700 text-white rounded-br-sm'
                        : 'bg-gray-100 text-gray-800 rounded-bl-sm'
                        }`}
                    >
                      <div className={`font-semibold text-xs mb-1.5 ${isOwnMessage ? 'text-blue-100' : 'text-gray-600'
                        }`}>
                        {isOwnMessage ? 'You' : msg.name}
                      </div>
                      <div className={`text-sm leading-relaxed ${isOwnMessage ? 'text-white' : 'text-gray-800'
                        }`}>
                        {msg.message}
                      </div>
                      <div
                        className={`text-xs mt-2 ${isOwnMessage ? 'text-blue-100' : 'text-gray-500'
                          }`}
                      >
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit'
                        })}
                      </div>
                    </div>
                    {isOwnMessage && (
                      <div
                        className="flex-shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-white font-semibold text-sm shadow-md"
                        style={{ backgroundColor: avatarData.color }}
                        title={msg.name}
                      >
                        {avatarData.initials}
                      </div>
                    )}
                  </div>
                );
              })
            )}
            <div ref={messagesEndRef} />
          </div>

          <form onSubmit={handleSendMessage} className="border-t border-gray-200 p-4 bg-gray-50">
            <div className="flex gap-3">
              <input
                type="text"
                value={inputMessage}
                onChange={(e) => setInputMessage(e.target.value)}
                placeholder="Type a message..."
                className="flex-1 px-4 py-3 border-2 border-gray-200 rounded-xl focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none transition-all placeholder:text-gray-400 bg-white"
              />
              <button
                type="submit"
                className="bg-gradient-to-r from-blue-600 to-purple-600 text-white px-8 py-3 rounded-xl font-semibold hover:from-blue-700 hover:to-purple-700 transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed shadow-lg hover:shadow-xl transform hover:scale-105 disabled:hover:scale-100"
                disabled={!inputMessage.trim()}
              >
                Send
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
