'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { getSocket } from '@/lib/socket';
import type { Socket } from 'socket.io-client';
import { getAvatarData } from '@/lib/avatar';
import EmojiPicker, { EmojiClickData, Theme } from 'emoji-picker-react';
import { Virtuoso, VirtuosoHandle } from 'react-virtuoso';

interface ReplyTo {
  id: string;
  name: string;
  message: string;
}

type HeatLevel = 'calm' | 'active' | 'intense';

interface HeatData {
  level: HeatLevel;
  count: number;
}

interface Message {
  id: string;
  name: string;
  message: string;
  timestamp: number;
  userId?: string;
  initials?: string;
  avatarColor?: string;
  replyTo?: ReplyTo;
  imageUrl?: string;
  mentions?: string[];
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
  const [replyTo, setReplyTo] = useState<ReplyTo | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [heatLevel, setHeatLevel] = useState<HeatLevel>('calm');
  const [isAtBottom, setIsAtBottom] = useState(true);
  const [hasNewMessages, setHasNewMessages] = useState(false);
  const [onlineUsers, setOnlineUsers] = useState<Array<{ userId: string; name: string }>>([]);
  const [onlineCount, setOnlineCount] = useState(0);
  const [showOnlineList, setShowOnlineList] = useState(false);
  const [mentionQuery, setMentionQuery] = useState('');
  const [showMentionAutocomplete, setShowMentionAutocomplete] = useState(false);
  const [mentionPosition, setMentionPosition] = useState<number | null>(null);
  const [selectedMentionIndex, setSelectedMentionIndex] = useState(0);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const emojiPickerRef = useRef<HTMLDivElement>(null);
  const mentionAutocompleteRef = useRef<HTMLDivElement>(null);
  const onlineListRef = useRef<HTMLDivElement>(null);
  const virtuosoRef = useRef<VirtuosoHandle>(null);
  const prevMessageCountRef = useRef(0);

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
            // Message is valid if it has id, name, timestamp, and either message text or imageUrl
            const isValid = !!(msg?.id && msg?.name && msg?.timestamp && (msg?.message || msg?.imageUrl));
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

      if (msg?.id && (msg?.message || msg?.imageUrl)) {
        setMessages((prev) => {
          // Check if this is the same message we sent optimistically
          // Match by name, message content or image, and timestamp (within 2 seconds)
          const optimisticIndex = prev.findIndex(m =>
            m.id.startsWith('temp-') &&
            m.name === msg.name &&
            (m.message === msg.message || m.imageUrl === msg.imageUrl) &&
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

    // Handle heat level updates
    socketInstance.on('heat:update', (data: HeatData) => {
      console.log('🔥 Heat update:', data.level, 'count:', data.count);
      setHeatLevel(data.level);
    });

    // Handle online users update
    socketInstance.on('members:update', (data: { count: number; users: Array<{ userId: string; name: string }> }) => {
      console.log('👥 Members update:', data.count, 'users');
      setOnlineCount(data.count);
      // Exclude current user from list
      setOnlineUsers(data.users.filter(u => u.userId !== userId));
    });

    // Handle mention notifications
    socketInstance.on('user:mentioned', (data: { messageId: string; from: string; message: string }) => {
      console.log('🔔 You were mentioned by', data.from);
      // Optional: Could scroll to message or show notification
    });
  }, [userId]);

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
            return !!(msg?.id && msg?.name && msg?.timestamp && (msg?.message || msg?.imageUrl));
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
            socketInstance.off('heat:update');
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
          socketInstance.off('messageDeleted');
          socketInstance.off('heat:update');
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

  // Filter users for autocomplete
  const filteredUsers = mentionQuery
    ? onlineUsers.filter(u => 
        u.name.toLowerCase().includes(mentionQuery.toLowerCase())
      ).slice(0, 7)
    : onlineUsers.slice(0, 7);

  // Insert mention into input
  const insertMention = (userName: string) => {
    if (mentionPosition !== null && inputRef.current) {
      const before = inputMessage.substring(0, mentionPosition);
      const after = inputMessage.substring(inputRef.current.selectionStart || inputMessage.length);
      const newText = `${before}@${userName} ${after}`;
      setInputMessage(newText);
      setShowMentionAutocomplete(false);
      setMentionQuery('');
      setMentionPosition(null);
      setSelectedMentionIndex(0);
      setTimeout(() => {
        inputRef.current?.focus();
        const newPos = mentionPosition + userName.length + 2; // @ + name + space
        inputRef.current?.setSelectionRange(newPos, newPos);
      }, 0);
    }
  };

  // Handle input change with mention detection
  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const value = e.target.value;
    setInputMessage(value);
    
    // Check for @ mention
    const cursorPos = e.target.selectionStart || 0;
    const textBeforeCursor = value.substring(0, cursorPos);
    const lastAtIndex = textBeforeCursor.lastIndexOf('@');
    
    if (lastAtIndex !== -1) {
      const textAfterAt = textBeforeCursor.substring(lastAtIndex + 1);
      // Check if there's a space after @ (mention ended)
      if (textAfterAt.includes(' ')) {
        setShowMentionAutocomplete(false);
        setMentionQuery('');
        setMentionPosition(null);
      } else {
        setMentionQuery(textAfterAt);
        setMentionPosition(lastAtIndex);
        setShowMentionAutocomplete(true);
        setSelectedMentionIndex(0);
      }
    } else {
      setShowMentionAutocomplete(false);
      setMentionQuery('');
      setMentionPosition(null);
    }
  };

  // Parse message with mentions for safe rendering
  const parseMessageWithMentions = (text: string, messageMentions?: string[]): React.ReactNode[] => {
    if (!text) return [];
    
    const parts: React.ReactNode[] = [];
    const mentionPattern = /@([^\s@]+(?:\s+[^\s@]+)*)/g;
    let lastIndex = 0;
    let match;
    
    while ((match = mentionPattern.exec(text)) !== null) {
      // Add text before mention
      if (match.index > lastIndex) {
        parts.push(text.substring(lastIndex, match.index));
      }
      
      // Check if it's a valid mention (any user in mentions array)
      const mentionedName = match[1].trim();
      // Check if any user (current or online) with this name has their userId in the mentions array
      const isMention = messageMentions && messageMentions.length > 0 && 
        ((name.toLowerCase() === mentionedName.toLowerCase() && messageMentions.includes(userId)) || // Current user
         onlineUsers.some(u => 
           u.name.toLowerCase() === mentionedName.toLowerCase() && 
           messageMentions.includes(u.userId)
         ));
      
      if (isMention) {
        parts.push(
          <span key={match.index} className="text-[#d4a857] font-semibold">
            @{mentionedName}
          </span>
        );
      } else {
        parts.push(`@${mentionedName}`);
      }
      
      lastIndex = match.index + match[0].length;
    }
    
    // Add remaining text
    if (lastIndex < text.length) {
      parts.push(text.substring(lastIndex));
    }
    
    return parts.length > 0 ? parts : [text];
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    
    // If there's an image preview, use the sendImage function instead
    if (imagePreview) {
      sendImage();
      return;
    }
    
    if (inputMessage.trim() && socket && userId) {
      const avatarData = getAvatarData(name);
      const messageData = {
        name,
        message: inputMessage.trim(),
        userId,
        replyTo: replyTo || undefined,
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
      setReplyTo(null);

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
        replyTo: replyTo || undefined,
      };

      console.log('✨ Adding optimistic message:', optimisticMessage);
      setMessages((prev) => [...prev, optimisticMessage]);
      
      // Scroll to bottom after sending own message
      setTimeout(() => {
        virtuosoRef.current?.scrollToIndex({
          index: messages.length,
          behavior: 'smooth',
          align: 'end',
        });
      }, 50);
    } else {
      console.warn('⚠️ Cannot send: no socket, no userId, or empty message');
      console.log('Socket:', socket);
      console.log('UserId:', userId);
      console.log('Input message:', inputMessage);
    }
  };

  const handleReply = (msg: Message) => {
    setReplyTo({
      id: msg.id,
      name: msg.name,
      message: msg.message,
    });
    inputRef.current?.focus();
  };

  const cancelReply = () => {
    setReplyTo(null);
  };

  const onEmojiClick = (emojiData: EmojiClickData) => {
    setInputMessage((prev) => prev + emojiData.emoji);
    setShowEmojiPicker(false);
    inputRef.current?.focus();
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Check file size (max 5MB)
      if (file.size > 5 * 1024 * 1024) {
        alert('Image size must be less than 5MB');
        return;
      }

      // Check file type
      if (!file.type.startsWith('image/')) {
        alert('Please select an image file');
        return;
      }

      const reader = new FileReader();
      reader.onloadend = () => {
        setImagePreview(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const cancelImage = () => {
    setImagePreview(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const sendImage = () => {
    if (imagePreview && socket && userId) {
      const avatarData = getAvatarData(name);
      const messageData = {
        name,
        message: inputMessage.trim(),
        userId,
        replyTo: replyTo || undefined,
        imageUrl: imagePreview,
      };

      console.log('📤 Sending image message');
      socket.emit('message', messageData, (response: any) => {
        console.log('📬 Image message acknowledgment:', response);
      });

      const messageText = inputMessage.trim();
      setInputMessage('');
      setReplyTo(null);
      setImagePreview(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }

      // Add optimistic update
      const tempId = `temp-${Date.now()}-${Math.random()}`;
      const optimisticMessage: Message = {
        id: tempId,
        name,
        message: messageText,
        timestamp: Date.now(),
        userId,
        initials: avatarData.initials,
        avatarColor: avatarData.color,
        replyTo: replyTo || undefined,
        imageUrl: imagePreview,
      };

      setMessages((prev) => [...prev, optimisticMessage]);
      
      // Scroll to bottom after sending own message
      setTimeout(() => {
        virtuosoRef.current?.scrollToIndex({
          index: messages.length,
          behavior: 'smooth',
          align: 'end',
        });
      }, 50);
    }
  };

  // Close emoji picker when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (emojiPickerRef.current && !emojiPickerRef.current.contains(event.target as Node)) {
        setShowEmojiPicker(false);
      }
      if (mentionAutocompleteRef.current && !mentionAutocompleteRef.current.contains(event.target as Node)) {
        setShowMentionAutocomplete(false);
      }
      if (onlineListRef.current && !onlineListRef.current.contains(event.target as Node)) {
        setShowOnlineList(false);
      }
    };

    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Handle new messages - scroll only if at bottom, otherwise show indicator
  useEffect(() => {
    const prevCount = prevMessageCountRef.current;
    const currentCount = messages.length;
    
    // Only act if a new message was added (not on initial load or other changes)
    if (currentCount > prevCount && prevCount > 0) {
      if (isAtBottom) {
        // User is at bottom, auto-scroll to new message
        virtuosoRef.current?.scrollToIndex({
          index: messages.length - 1,
          behavior: 'smooth',
          align: 'end',
        });
      } else {
        // User is scrolled up and new message arrived, show indicator
        setHasNewMessages(true);
      }
    }
    
    // Update the ref for next comparison
    prevMessageCountRef.current = currentCount;
  }, [messages.length, isAtBottom]);

  // Scroll to bottom and clear indicator
  const scrollToBottom = () => {
    virtuosoRef.current?.scrollToIndex({
      index: messages.length - 1,
      behavior: 'smooth',
      align: 'end',
    });
    setHasNewMessages(false);
  };

  // Clear new messages indicator when user scrolls to bottom
  useEffect(() => {
    if (isAtBottom) {
      setHasNewMessages(false);
    }
  }, [isAtBottom]);

  if (!nameSet) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#1e1e1e] p-4 sm:p-6">
        <div className="w-full max-w-sm">
          <div className="mb-6 sm:mb-8">
            <h1 className="text-xl sm:text-2xl font-bold text-[#d4d4d4] tracking-tight">
              🐝 BuzzChat
            </h1>
            <p className="text-[#6d6d6d] text-xs sm:text-sm mt-1 font-mono">anonymous. ephemeral. real-time.</p>
          </div>
          <form onSubmit={handleSetName} className="space-y-4">
            <div>
              <label htmlFor="name" className="block text-[10px] sm:text-xs font-mono text-[#9d9d9d] mb-2 uppercase tracking-wider">
                Pick a name
              </label>
              <input
                id="name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="anonymous_user"
                className="w-full px-3 py-2.5 sm:py-3 bg-[#3c3c3c] border border-[#4c4c4c] text-[#d4d4d4] placeholder:text-[#6d6d6d] focus:border-[#d4a857] focus:outline-none transition-colors font-mono text-sm sm:text-base rounded"
                autoFocus
              />
            </div>
            <button
              type="submit"
              disabled={!name.trim()}
              className="w-full bg-[#b8860b] text-white py-2.5 sm:py-3 font-mono font-medium hover:bg-[#d4a857] active:bg-[#d4a857] transition-colors disabled:opacity-30 disabled:cursor-not-allowed rounded text-sm sm:text-base"
            >
              Enter chat →
            </button>
          </form>
          <p className="text-[#4d4d4d] text-[10px] sm:text-xs mt-4 sm:mt-6 font-mono">
            messages expire after 1 hour
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className={`h-screen w-screen flex justify-center bg-[#1e1e1e] heat-${heatLevel} overflow-hidden`}>
      {/* Chat Container */}
      <div className="w-full max-w-2xl flex flex-col h-full bg-[#1e1e1e] sm:border-x sm:border-[#3c3c3c]">
        {/* Header */}
        <header className="flex-shrink-0 bg-[#252526] border-b border-[#3c3c3c] px-3 sm:px-4 py-2 sm:py-3 flex justify-between items-center">
          <div className="flex items-center gap-2 sm:gap-4">
            <h1 className="text-base sm:text-lg font-bold text-[#d4d4d4]">🐝 BuzzChat</h1>
            <div className="flex items-center gap-2 sm:gap-3">
              <span className={`inline-flex items-center gap-1 sm:gap-1.5 text-[10px] sm:text-xs font-mono ${isConnected ? 'text-[#4ec9b0]' : 'text-[#f14c4c]'}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${isConnected ? 'bg-[#4ec9b0]' : 'bg-[#f14c4c] animate-pulse'}`}></span>
                <span className="hidden xs:inline">{isConnected ? 'live' : 'connecting'}</span>
              </span>
              <span className={`heat-badge inline-flex items-center gap-1 sm:gap-1.5 px-1.5 sm:px-2 py-0.5 border rounded heat-badge-${heatLevel}`}>
                {heatLevel}
              </span>
              {/* Online count (NEW - ActiveUsersCount) */}
              <div className="pl-1">
                {/* Dynamically import to avoid SSR mismatches if needed */}
                {/* @ts-ignore */}
                {typeof window !== 'undefined' && require('./ActiveUsersCount').default && (
                  require('./ActiveUsersCount').default({ count: onlineCount })
                )}
              </div>
              {/* Old button/list implementation remains below for user list popover */}
              <div className="relative" ref={onlineListRef}>
                <button
                  type="button"
                  onClick={() => setShowOnlineList(!showOnlineList)}
                  className="inline-flex items-center gap-1 sm:gap-1.5 text-[10px] sm:text-xs font-mono text-[#9d9d9d] hover:text-[#d4d4d4] transition-colors"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-[#4ec9b0]"></span>
                  {onlineCount} online
                </button>
                
                {showOnlineList && (
                  <div className="absolute top-full left-0 mt-2 bg-[#252526] border border-[#3c3c3c] rounded shadow-lg p-2 min-w-[200px] max-h-[300px] overflow-y-auto z-50">
                    <div className="text-[10px] font-mono text-[#6d6d6d] mb-2 uppercase">Online Users</div>
                    {onlineUsers.length === 0 ? (
                      <div className="text-[#6d6d6d] text-xs font-mono py-2">No other users online</div>
                    ) : (
                      onlineUsers.map(user => (
                        <div key={user.userId} className="flex items-center gap-2 py-1 px-2 hover:bg-[#2d2d30] rounded">
                          <div 
                            className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-mono"
                            style={{ backgroundColor: getAvatarData(user.name).color + '40', color: getAvatarData(user.name).color }}
                          >
                            {getAvatarData(user.name).initials}
                          </div>
                          <span className="text-[#d4d4d4] text-xs">{user.name}</span>
                        </div>
                      ))
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className="text-xs sm:text-sm font-mono text-[#9d9d9d] truncate max-w-[100px] sm:max-w-none">
            {name}
          </div>
        </header>

        {/* Messages */}
        <div className="flex-1 overflow-hidden flex flex-col min-h-0 relative">
          {messages.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center px-4">
              <p className="text-[#6d6d6d] font-mono text-sm">no messages yet</p>
              <p className="text-[#4d4d4d] font-mono text-xs mt-1">be the first to say something</p>
            </div>
          ) : (
            <Virtuoso
              ref={virtuosoRef}
              data={messages}
              className="flex-1 !overflow-x-hidden"
              style={{ width: '100%' }}
              initialTopMostItemIndex={messages.length - 1}
              atBottomStateChange={(atBottom) => setIsAtBottom(atBottom)}
              atBottomThreshold={100}
              itemContent={(index, msg) => {
                const isOwnMessage = msg.name === name || msg.userId === userId;

                return (
                  <div className={`py-1 sm:py-1.5 px-2 sm:px-4 flex ${isOwnMessage ? 'justify-end' : 'justify-start'}`}>
                    <div className={`group flex items-start gap-1 max-w-[85%] sm:max-w-[70%] ${isOwnMessage ? 'flex-row-reverse' : 'flex-row'}`}>
                      {/* Chat bubble */}
                      <div className="flex flex-col">
                        <div
                          className={`msg-bubble px-2.5 sm:px-3 py-2 rounded overflow-hidden ${
                            isOwnMessage 
                              ? 'bg-[#3d3424] border-[#5c4d35]' 
                              : 'bg-[#252526] border-[#3c3c3c]'
                          }`}
                        >
                          {/* Reply context */}
                          {msg.replyTo && (
                            <div className="mb-2 pl-2 border-l-2 border-[#d4a857]">
                              <span className="text-[#d4a857] text-[10px] sm:text-xs font-mono">{msg.replyTo.name}</span>
                              <p className="text-[#9d9d9d] text-[10px] sm:text-xs truncate">{msg.replyTo.message}</p>
                            </div>
                          )}
                          
                          {/* Sender name - only for others */}
                          {!isOwnMessage && (
                            <div className="mb-1">
                              <span className="text-[10px] sm:text-xs font-mono font-semibold text-[#4ec9b0]">
                                {msg.name}
                              </span>
                            </div>
                          )}
                          
                          {/* Image */}
                          {msg.imageUrl && (
                            <div className="mb-1">
                              <img
                                src={msg.imageUrl}
                                alt=""
                                className={`max-w-full max-h-48 sm:max-h-64 cursor-pointer transition-all rounded ${
                                  heatLevel === 'intense' ? 'heat-image-blur' : ''
                                }`}
                                onClick={() => window.open(msg.imageUrl, '_blank')}
                              />
                            </div>
                          )}
                          
                          {/* Message */}
                          {msg.message && (
                            <p className="text-[#d4d4d4] text-[13px] sm:text-sm leading-relaxed break-all">
                              {parseMessageWithMentions(msg.message, msg.mentions)}
                            </p>
                          )}
                        </div>
                        
                        {/* Time */}
                        <div className={`mt-0.5 ${isOwnMessage ? 'text-right' : 'text-left'}`}>
                          <span className="text-[#6d6d6d] text-[9px] sm:text-[10px] font-mono">
                            {new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </div>
                      
                      {/* Reply button - side of bubble */}
                      <button
                        onClick={() => handleReply(msg)}
                        className="p-1.5 text-[#6d6d6d] hover:text-[#d4a857] active:text-[#d4a857] transition-all opacity-0 group-hover:opacity-100 hover:bg-[#3c3c3c] rounded-full flex-shrink-0 mt-1"
                        title="Reply"
                      >
                        <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h10a8 8 0 018 8v2M3 10l6 6m-6-6l6-6" />
                        </svg>
                      </button>
                    </div>
                  </div>
                );
              }}
            />
          )}
          
          {/* New Messages Indicator */}
          {hasNewMessages && (
            <button
              onClick={scrollToBottom}
              className="absolute bottom-4 left-1/2 -translate-x-1/2 flex items-center gap-2 px-3 py-1.5 bg-[#d4a857] text-[#1e1e1e] rounded-full font-mono text-xs font-medium shadow-lg hover:bg-[#e5b968] transition-colors animate-bounce"
            >
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 14l-7 7m0 0l-7-7m7 7V3" />
              </svg>
              New messages
            </button>
          )}
      </div>

        {/* Input Area - Fixed at bottom */}
        <div className="flex-shrink-0 bg-[#252526] border-t border-[#3c3c3c]">
          <form onSubmit={handleSendMessage} className="p-2 sm:p-4">
            {/* Reply preview */}
            {replyTo && (
              <div className="mb-2 sm:mb-3 flex items-center justify-between text-sm border-l-2 border-[#d4a857] pl-2 sm:pl-3 py-1 bg-[#2d2d30] rounded-r">
                <div className="flex-1 min-w-0">
                  <span className="text-[#d4a857] font-mono text-[10px] sm:text-xs">replying to {replyTo.name}</span>
                  <p className="text-[#9d9d9d] text-[10px] sm:text-xs truncate">{replyTo.message}</p>
                </div>
                <button type="button" onClick={cancelReply} className="text-[#6d6d6d] hover:text-[#d4d4d4] text-xs px-2 flex-shrink-0">
                  ✕
                </button>
              </div>
            )}

            {/* Image preview */}
            {imagePreview && (
              <div className="mb-2 sm:mb-3 flex items-center gap-2 sm:gap-3 p-2 bg-[#2d2d30] border border-[#3c3c3c] rounded">
                <img src={imagePreview} alt="" className="w-12 h-12 sm:w-16 sm:h-16 object-cover rounded" />
                <div className="flex-1">
                  <p className="text-[#9d9d9d] text-[10px] sm:text-xs font-mono">image ready</p>
                  <div className="flex gap-2 mt-1">
                    <button type="button" onClick={sendImage} className="text-[10px] sm:text-xs font-mono text-[#d4a857] hover:underline">
                      send
                    </button>
                    <button type="button" onClick={cancelImage} className="text-[10px] sm:text-xs font-mono text-[#6d6d6d] hover:text-[#d4d4d4]">
                      cancel
                    </button>
                  </div>
                </div>
              </div>
            )}

            <div className="flex gap-1.5 sm:gap-2 items-center">
              {/* Emoji */}
              <div className="relative" ref={emojiPickerRef}>
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker(!showEmojiPicker)}
                  className="p-1.5 sm:p-2 text-[#6d6d6d] hover:text-[#dcdcaa] active:text-[#dcdcaa] transition-colors rounded hover:bg-[#37373d]"
                  title="emoji"
                >
                  <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M14.828 14.828a4 4 0 01-5.656 0M9 10h.01M15 10h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                  </svg>
                </button>
                {showEmojiPicker && (
                  <div className="absolute bottom-12 left-0 z-50">
                    <EmojiPicker onEmojiClick={onEmojiClick} theme={Theme.DARK} width={280} height={350} />
                  </div>
                )}
              </div>

              {/* Image upload */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="p-1.5 sm:p-2 text-[#6d6d6d] hover:text-[#d4a857] active:text-[#d4a857] transition-colors rounded hover:bg-[#37373d]"
                title="image"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
              </button>
              <input ref={fileInputRef} type="file" accept="image/*" onChange={handleImageSelect} className="hidden" />

              {/* Input */}
              <div className="flex-1 min-w-0 relative">
                <input
                  ref={inputRef}
                  type="text"
                  value={inputMessage}
                  onChange={handleInputChange}
                  onKeyDown={(e) => {
                    if (showMentionAutocomplete && filteredUsers.length > 0) {
                      if (e.key === 'ArrowDown') {
                        e.preventDefault();
                        setSelectedMentionIndex(prev => 
                          prev < filteredUsers.length - 1 ? prev + 1 : prev
                        );
                      } else if (e.key === 'ArrowUp') {
                        e.preventDefault();
                        setSelectedMentionIndex(prev => prev > 0 ? prev - 1 : 0);
                      } else if (e.key === 'Enter' && filteredUsers[selectedMentionIndex]) {
                        e.preventDefault();
                        insertMention(filteredUsers[selectedMentionIndex].name);
                      } else if (e.key === 'Escape') {
                        setShowMentionAutocomplete(false);
                      }
                    }
                  }}
                  placeholder={replyTo ? `reply...` : "message"}
                  className="chat-input w-full px-2.5 sm:px-3 py-2 bg-[#3c3c3c] border border-[#4c4c4c] text-[#d4d4d4] placeholder:text-[#6d6d6d] font-mono text-sm rounded"
                />
                
                {/* Mention Autocomplete */}
                {showMentionAutocomplete && filteredUsers.length > 0 && (
                  <div 
                    ref={mentionAutocompleteRef}
                    className="absolute bottom-full left-0 mb-2 bg-[#252526] border border-[#3c3c3c] rounded shadow-lg max-h-[200px] overflow-y-auto z-50 min-w-[200px]"
                  >
                    {filteredUsers.map((user, index) => (
                      <button
                        key={user.userId}
                        type="button"
                        onClick={() => insertMention(user.name)}
                        onMouseEnter={() => setSelectedMentionIndex(index)}
                        className={`w-full text-left px-3 py-2 flex items-center gap-2 transition-colors ${
                          index === selectedMentionIndex 
                            ? 'bg-[#2d2d30]' 
                            : 'hover:bg-[#2d2d30]'
                        }`}
                      >
                        <div 
                          className="w-6 h-6 rounded-full flex items-center justify-center text-xs font-mono flex-shrink-0"
                          style={{ backgroundColor: getAvatarData(user.name).color + '40', color: getAvatarData(user.name).color }}
                        >
                          {getAvatarData(user.name).initials}
                        </div>
                        <span className="text-[#d4d4d4] text-sm truncate">{user.name}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Send */}
              <button
                type="submit"
                disabled={!inputMessage.trim() && !imagePreview}
                className="px-3 sm:px-4 py-2 bg-[#b8860b] text-white font-mono text-sm font-medium hover:bg-[#d4a857] active:bg-[#d4a857] transition-colors disabled:opacity-30 disabled:cursor-not-allowed rounded flex-shrink-0"
              >
                <span className="hidden sm:inline">send</span>
                <svg className="w-5 h-5 sm:hidden" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
                </svg>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
