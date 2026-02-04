import { config } from 'dotenv';
import { resolve } from 'path';
import { Redis } from '@upstash/redis';

// Load environment variables from .env.local
function loadEnv() {
  if (process.env.UPSTASH_REDIS_REST_URL) {
    return; // Already loaded
  }
  
  const envPaths = [
    resolve(process.cwd(), '.env.local'),
    resolve(process.cwd(), '.env'),
  ];

  for (const envPath of envPaths) {
    const envResult = config({ path: envPath });
    if (!envResult.error && process.env.UPSTASH_REDIS_REST_URL) {
      console.log(`✅ Loaded environment from: ${envPath}`);
      return;
    }
  }
}

// Load env immediately
loadEnv();

// Lazy initialization of Redis client
let redisInstance: Redis | null = null;

function getRedis(): Redis {
  if (!redisInstance) {
    const redisUrl = process.env.UPSTASH_REDIS_REST_URL || '';
    const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN || '';

    if (!redisUrl || !redisToken) {
      // Try loading env one more time
      loadEnv();
      const retryUrl = process.env.UPSTASH_REDIS_REST_URL || '';
      const retryToken = process.env.UPSTASH_REDIS_REST_TOKEN || '';
      
      if (!retryUrl || !retryToken) {
        console.error('❌ Error: UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN is missing!');
        console.error('   Current working directory:', process.cwd());
        throw new Error('Redis credentials are required. Please set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN in .env.local');
      }
      
      redisInstance = new Redis({
        url: retryUrl,
        token: retryToken,
      });
      console.log('✅ Redis client initialized with credentials');
    } else {
      redisInstance = new Redis({
        url: redisUrl,
        token: redisToken,
      });
      console.log('✅ Redis client initialized with credentials');
    }
  }
  return redisInstance;
}

const redis = getRedis();

export interface ReplyTo {
  id: string;
  name: string;
  message: string;
}

export interface Reaction {
  emoji: string;
  users: string[]; // userIds who reacted
}

export interface Message {
  id: string;
  name: string;
  message: string;
  timestamp: number;
  userId?: string;
  initials?: string;
  avatarColor?: string;
  replyTo?: ReplyTo;
  imageUrl?: string;
  reactions?: { [emoji: string]: string[] }; // emoji -> userIds
  mentions?: string[]; // Array of userIds who were mentioned
}

const MESSAGES_KEY = 'chat:messages';
const MESSAGE_TTL = 3600; // 1 hour in seconds
const SESSION_KEY_PREFIX = 'chat:session:';
const SESSION_TTL = 3600; // 1 hour in seconds

export async function addMessage(message: Message): Promise<void> {
  try {
    const messageJson = JSON.stringify(message);
    await redis.lpush(MESSAGES_KEY, messageJson);
    await redis.expire(MESSAGES_KEY, MESSAGE_TTL);
    
    // Keep only last 100 messages
    await redis.ltrim(MESSAGES_KEY, 0, 99);
  } catch (error) {
    console.error('Error adding message to Redis:', error);
    throw error;
  }
}

export async function getMessages(): Promise<Message[]> {
  try {
    const messages = await redis.lrange(MESSAGES_KEY, 0, -1);
    console.log('🔍 Redis returned:', messages?.length || 0, 'raw messages');
    
    if (!messages || messages.length === 0) {
      console.log('📭 No messages found in Redis');
      return [];
    }
    
    // Handle both string and object formats from Redis
    const parsedMessages = messages.map((msg, index): Message => {
      console.log(`📄 Processing message ${index + 1}:`, typeof msg, msg);
      
      // If it's already an object, return it directly
      if (typeof msg === 'object' && msg !== null && !Array.isArray(msg)) {
        const messageObj = msg as any;
        if (messageObj.id && messageObj.name && messageObj.message) {
          console.log(`✅ Message ${index + 1} is valid object:`, messageObj);
          return messageObj as Message;
        } else {
          console.warn(`⚠️ Message ${index + 1} object missing fields:`, messageObj);
        }
      }
      // If it's a string, parse it
      if (typeof msg === 'string') {
        try {
          const parsed = JSON.parse(msg);
          console.log(`✅ Message ${index + 1} parsed from string:`, parsed);
          return parsed;
        } catch (parseError) {
          console.error(`❌ Error parsing message ${index + 1}:`, parseError, 'Message:', msg);
          return {
            id: `error-${Date.now()}-${index}`,
            name: 'System',
            message: 'Error loading message',
            timestamp: Date.now(),
          };
        }
      }
      // Fallback for unexpected types
      console.warn(`⚠️ Unexpected message ${index + 1} type:`, typeof msg, msg);
      return {
        id: `error-${Date.now()}-${index}`,
        name: 'System',
        message: 'Invalid message format',
        timestamp: Date.now(),
      };
    }).filter((msg): msg is Message => {
      // Filter out invalid messages
      // Message is valid if it has id, name, timestamp, and either message text or imageUrl
      const isValid = !!(msg && msg.id && msg.name && msg.timestamp && (msg.message || msg.imageUrl));
      if (!isValid) {
        console.warn('⚠️ Filtered out invalid message:', msg);
      }
      return isValid;
    }).reverse();
    
    console.log('✅ Returning', parsedMessages.length, 'valid messages');
    return parsedMessages;
  } catch (error) {
    console.error('❌ Error getting messages from Redis:', error);
    return [];
  }
}

export async function clearMessages(): Promise<void> {
  try {
    await redis.del(MESSAGES_KEY);
  } catch (error) {
    console.error('Error clearing messages from Redis:', error);
    throw error;
  }
}

// Reaction Management
export async function toggleReaction(messageId: string, userId: string, emoji: string): Promise<Message | null> {
  try {
    const messages = await redis.lrange(MESSAGES_KEY, 0, -1);
    
    if (!messages || messages.length === 0) {
      return null;
    }
    
    // Find the message
    let messageIndex = -1;
    let targetMessage: Message | null = null;
    
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      let parsed: Message;
      
      if (typeof msg === 'object' && msg !== null) {
        parsed = msg as Message;
      } else if (typeof msg === 'string') {
        parsed = JSON.parse(msg);
      } else {
        continue;
      }
      
      if (parsed.id === messageId) {
        messageIndex = i;
        targetMessage = parsed;
        break;
      }
    }
    
    if (messageIndex === -1 || !targetMessage) {
      console.log('Message not found for reaction:', messageId);
      return null;
    }
    
    // Initialize reactions if not present
    if (!targetMessage.reactions) {
      targetMessage.reactions = {};
    }
    
    // Toggle the reaction
    if (!targetMessage.reactions[emoji]) {
      targetMessage.reactions[emoji] = [];
    }
    
    const userIndex = targetMessage.reactions[emoji].indexOf(userId);
    if (userIndex === -1) {
      // Add reaction
      targetMessage.reactions[emoji].push(userId);
    } else {
      // Remove reaction
      targetMessage.reactions[emoji].splice(userIndex, 1);
      // Clean up empty arrays
      if (targetMessage.reactions[emoji].length === 0) {
        delete targetMessage.reactions[emoji];
      }
    }
    
    // Update message in Redis
    await redis.lset(MESSAGES_KEY, messageIndex, JSON.stringify(targetMessage));
    
    console.log('✅ Reaction toggled:', emoji, 'on message:', messageId);
    return targetMessage;
  } catch (error) {
    console.error('Error toggling reaction:', error);
    return null;
  }
}

// Session Management Functions
export interface SessionData {
  socketId: string;
  connectedAt: number;
  name: string;
}

export async function addActiveSession(userId: string, socketId: string, name: string): Promise<void> {
  try {
    const sessionKey = `${SESSION_KEY_PREFIX}${userId}`;
    const sessionData: SessionData = {
      socketId,
      connectedAt: Date.now(),
      name,
    };
    await redis.set(sessionKey, JSON.stringify(sessionData));
    await redis.expire(sessionKey, SESSION_TTL);
  } catch (error) {
    console.error('Error adding active session:', error);
    throw error;
  }
}

export async function removeActiveSession(userId: string): Promise<void> {
  try {
    const sessionKey = `${SESSION_KEY_PREFIX}${userId}`;
    await redis.del(sessionKey);
  } catch (error) {
    console.error('Error removing active session:', error);
    throw error;
  }
}

export async function isUserActive(userId: string): Promise<boolean> {
  try {
    const sessionKey = `${SESSION_KEY_PREFIX}${userId}`;
    const session = await redis.get<string>(sessionKey);
    return !!session;
  } catch (error) {
    console.error('Error checking if user is active:', error);
    return false;
  }
}

export async function getUserSession(userId: string): Promise<SessionData | null> {
  try {
    const sessionKey = `${SESSION_KEY_PREFIX}${userId}`;
    const session = await redis.get<string>(sessionKey);
    if (!session) {
      return null;
    }
    return JSON.parse(session) as SessionData;
  } catch (error) {
    console.error('Error getting user session:', error);
    return null;
  }
}

// Activity Tracking for Heatmap
const ACTIVITY_KEY = 'room:global:activity';
const ACTIVITY_TTL = 10; // 10 seconds

export type HeatLevel = 'calm' | 'active' | 'intense';

export interface HeatData {
  level: HeatLevel;
  count: number;
}

export async function incrementActivity(): Promise<HeatData> {
  try {
    const count = await redis.incr(ACTIVITY_KEY);
    await redis.expire(ACTIVITY_KEY, ACTIVITY_TTL);
    
    const level = getHeatLevel(count);
    return { level, count };
  } catch (error) {
    console.error('Error incrementing activity:', error);
    return { level: 'calm', count: 0 };
  }
}

export function getHeatLevel(count: number): HeatLevel {
  if (count <= 5) return 'calm';
  if (count <= 20) return 'active';
  return 'intense';
}

export default redis;
