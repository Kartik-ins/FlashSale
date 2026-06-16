import Redis from 'ioredis';
import prisma from '../repositories/prisma.client';
import logger from '../config/logger.config';

export class CacheService {
  private redis: Redis | null = null;
  private memoryCache = new Map<string, number>();
  private useRedis = false;

  constructor() {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    try {
      this.redis = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        lazyConnect: true,
      });

      this.redis.on('error', (err) => {
        logger.error(`Redis error: ${err.message}. Falling back to In-Memory cache.`);
        this.useRedis = false;
      });

      this.redis.on('connect', () => {
        logger.info('Connected to Redis server successfully.');
        this.useRedis = true;
      });
    } catch (error: any) {
      logger.error(`Failed to initialize Redis client: ${error.message}. Using In-Memory cache.`);
    }
  }

  /**
   * Warm up the cache by loading active event inventory from PostgreSQL on startup.
   */
  async warmUp(): Promise<void> {
    logger.info('Warming up ticket inventory cache...');
    try {
      const events = await prisma.event.findMany();
      
      if (this.redis) {
        try {
          await this.redis.connect();
          this.useRedis = true;
        } catch {
          this.useRedis = false;
        }
      }

      for (const event of events) {
        if (this.useRedis && this.redis) {
          await this.redis.set(`event:inventory:${event.id}`, event.availableTickets);
        } else {
          this.memoryCache.set(event.id, event.availableTickets);
        }
        logger.info(`Cached inventory for event "${event.title}" ID: ${event.id} - ${event.availableTickets} tickets`);
      }
      logger.info('Cache warm-up completed.');
    } catch (error: any) {
      logger.error(`Cache warm-up failed: ${error.message}`);
      throw error;
    }
  }

  /**
   * Atomic inventory check and decrement.
   * Returns:
   *  1  -> Decrement successful (ticket allocated)
   *  0  -> Sold out (inventory was 0 or less)
   * -1  -> Event not found in cache
   */
  async decrementInventory(eventId: string): Promise<number> {
    if (this.useRedis && this.redis) {
      // Define Lua script to check inventory and decrement atomically
      const luaScript = `
        local count = redis.call('get', KEYS[1])
        if not count then
          return -1
        end
        count = tonumber(count)
        if count <= 0 then
          return 0
        end
        redis.call('decr', KEYS[1])
        return 1
      `;
      
      try {
        const result = await this.redis.eval(luaScript, 1, `event:inventory:${eventId}`);
        return Number(result);
      } catch (error: any) {
        logger.error(`Redis atomic decrement failed: ${error.message}. Retrying via Memory cache.`);
        this.useRedis = false; // Disable Redis to fall back to memory
      }
    }

    // In-memory fallback (synchronous and atomic in single-threaded Node.js)
    const count = this.memoryCache.get(eventId);
    if (count === undefined) {
      return -1;
    }
    if (count <= 0) {
      return 0;
    }
    this.memoryCache.set(eventId, count - 1);
    return 1;
  }

  async shutdown(): Promise<void> {
    if (this.redis) {
      logger.info('Shutting down CacheService Redis connection...');
      try {
        await this.redis.quit();
      } catch (error: any) {
        logger.error(`Error shutting down CacheService Redis client: ${error.message}`);
      }
    }
  }
}

// Export a single instance to share across the application
export const cacheService = new CacheService();
