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

export interface Message {
  id: string;
  name: string;
  message: string;
  timestamp: number;
  userId?: string;
  initials?: string;
  avatarColor?: string;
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
      const isValid = !!(msg && msg.id && msg.name && msg.message && msg.timestamp);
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

export default redis;
