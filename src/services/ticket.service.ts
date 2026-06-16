import { cacheService } from './cache.service';
import { queueService } from './queue.service';
import { BadRequestError, NotFoundError } from '../utils/errors/app.error';
import { Ticket, TicketStatus } from '@prisma/client';
import { v4 as uuidV4 } from 'uuid';
import logger from '../config/logger.config';

export class TicketService {
  /**
   * Processes a ticket purchase asynchronously.
   * Decrements inventory atomically in cache and delegates DB persistence to a queue worker.
   */
  async purchaseTicket(eventId: string, userId: string): Promise<Ticket> {
    // 1. Atomic pre-decrement inside Redis or In-Memory cache
    const cacheResult = await cacheService.decrementInventory(eventId);

    if (cacheResult === -1) {
      throw new NotFoundError('Event not found');
    }

    if (cacheResult === 0) {
      throw new BadRequestError('Tickets are sold out');
    }

    // 2. Generate the Ticket ID ahead of database insertion
    const ticketId = uuidV4();

    // 3. Delegate PostgreSQL write operation to the background task queue
    await queueService.enqueueTicket(ticketId, eventId, userId);

    logger.info(`Ticket pre-allocated successfully. Ticket ID: ${ticketId}, Queue Length: ${await queueService.getQueueLength()}`);

    // 4. Return the ticket payload immediately to the client
    return {
      id: ticketId,
      eventId,
      userId,
      status: TicketStatus.CONFIRMED,
      createdAt: new Date(),
    };
  }
}
