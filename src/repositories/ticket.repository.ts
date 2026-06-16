import prisma from './prisma.client';
import { Ticket, TicketStatus } from '@prisma/client';

export class TicketRepository {
  /**
   * Create a new ticket record.
   * 
   * @param eventId 
   * @param userId 
   * @param status 
   * @returns Ticket
   */
  async createTicket(eventId: string, userId: string, status: TicketStatus): Promise<Ticket> {
    return prisma.ticket.create({
      data: {
        eventId,
        userId,
        status,
      },
    });
  }

  /**
   * Retrieve a ticket by ID.
   * 
   * @param id 
   * @returns Ticket | null
   */
  async findById(id: string): Promise<Ticket | null> {
    return prisma.ticket.findUnique({
      where: { id }
    });
  }
}
