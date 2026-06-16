import prisma from '../repositories/prisma.client';
import logger from '../config/logger.config';
import { TicketStatus } from '@prisma/client';
import Redis from 'ioredis';

interface TicketTask {
  ticketId: string;
  eventId: string;
  userId: string;
}

export class QueueService {
  private queue: TicketTask[] = [];
  private isProcessingMemory = false;
  
  private redis: Redis | null = null;
  private redisWorker: Redis | null = null;
  private useRedis = false;
  private clientConnected = false;
  private workerConnected = false;
  private isShuttingDown = false;

  constructor() {
    const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379';
    try {
      this.redis = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        lazyConnect: true,
      });

      this.redisWorker = new Redis(redisUrl, {
        maxRetriesPerRequest: 1,
        lazyConnect: true,
      });

      this.redis.on('error', (err) => {
        logger.error(`Queue Redis client error: ${err.message}. Falling back to In-Memory queue.`);
        this.useRedis = false;
        this.clientConnected = false;
      });

      this.redis.on('connect', () => {
        logger.info('Queue Redis client connected successfully.');
        this.clientConnected = true;
        if (this.workerConnected) {
          this.useRedis = true;
        }
      });

      this.redisWorker.on('error', (err) => {
        logger.error(`Queue Redis worker error: ${err.message}.`);
        this.useRedis = false;
        this.workerConnected = false;
      });

      this.redisWorker.on('connect', () => {
        logger.info('Queue Redis worker client connected successfully.');
        this.workerConnected = true;
        if (this.clientConnected) {
          this.useRedis = true;
        }
      });

      this.connectRedis();
    } catch (error: any) {
      logger.error(`Failed to initialize Queue Redis clients: ${error.message}. Using In-Memory queue.`);
      this.useRedis = false;
    }

    this.startRedisWorker();
  }

  private async connectRedis(): Promise<void> {
    try {
      if (this.redis && this.redisWorker) {
        await Promise.all([
          this.redis.connect(),
          this.redisWorker.connect()
        ]);
      }
    } catch (error: any) {
      logger.error(`Failed to connect Queue Redis clients: ${error.message}`);
    }
  }

  async enqueueTicket(ticketId: string, eventId: string, userId: string): Promise<void> {
    const task: TicketTask = { ticketId, eventId, userId };
    
    if (this.useRedis && this.redis) {
      try {
        await this.redis.lpush('tickets:queue', JSON.stringify(task));
        logger.info(`Enqueued ticket task to Redis. Ticket ID: ${ticketId}`);
        return;
      } catch (error: any) {
        logger.error(`Failed to push to Redis queue: ${error.message}. Falling back to memory.`);
        this.useRedis = false;
      }
    }

    this.queue.push(task);
    this.processMemoryQueue();
  }

  private async startRedisWorker(): Promise<void> {
    while (!this.isShuttingDown) {
      if (this.useRedis && this.redisWorker) {
        try {
          const result = await this.redisWorker.brpop('tickets:queue', 2);
          if (result) {
            const [_, taskString] = result;
            const task: TicketTask = JSON.parse(taskString);
            await this.processTask(task);
          }
        } catch (error: any) {
          if (error.message && !error.message.includes('Connection is closed')) {
            logger.error(`Queue Redis worker run error: ${error.message}`);
          }
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      } else {
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
    }
  }

  private async processTask(task: TicketTask): Promise<void> {
    const { ticketId, eventId, userId } = task;
    try {
      await prisma.$transaction([
        prisma.event.update({
          where: { id: eventId },
          data: {
            availableTickets: {
              decrement: 1,
            },
            version: {
              increment: 1,
            },
          },
        }),
        prisma.ticket.create({
          data: {
            id: ticketId,
            eventId: eventId,
            userId: userId,
            status: TicketStatus.CONFIRMED,
          },
        }),
      ]);

      logger.info(`Asynchronously saved ticket to PostgreSQL. Ticket ID: ${ticketId}, Event ID: ${eventId}, User ID: ${userId}`);
    } catch (error: any) {
      logger.error(`Failed to process ticket database write for Ticket ID: ${ticketId}: ${error.message}`);
      
      if (this.useRedis && this.redis) {
        try {
          await this.redis.lpush('tickets:dlq', JSON.stringify({ ...task, error: error.message, failedAt: new Date() }));
          logger.warn(`Failed task pushed to Redis DLQ (tickets:dlq). Ticket ID: ${ticketId}`);
        } catch (dlqError: any) {
          logger.error(`Failed to push failed task to DLQ: ${dlqError.message}`);
        }
      }
    }
  }

  private async processMemoryQueue(): Promise<void> {
    if (this.isProcessingMemory) {
      return;
    }

    this.isProcessingMemory = true;

    while (this.queue.length > 0) {
      const task = this.queue.shift();
      if (!task) continue;
      await this.processTask(task);
    }

    this.isProcessingMemory = false;
  }

  async getQueueLength(): Promise<number> {
    if (this.useRedis && this.redis) {
      try {
        return await this.redis.llen('tickets:queue');
      } catch (error: any) {
        logger.error(`Failed to retrieve Redis queue length: ${error.message}`);
      }
    }
    return this.queue.length;
  }

  async shutdown(): Promise<void> {
    this.isShuttingDown = true;
    logger.info('Shutting down QueueService...');
    
    const disconnectPromises: Promise<void>[] = [];
    if (this.redis) {
      disconnectPromises.push(this.redis.quit().then(() => {}).catch(() => {}));
    }
    if (this.redisWorker) {
      disconnectPromises.push(this.redisWorker.quit().then(() => {}).catch(() => {}));
    }
    
    await Promise.all(disconnectPromises);
    logger.info('QueueService shutdown complete.');
  }
}

export const queueService = new QueueService();
