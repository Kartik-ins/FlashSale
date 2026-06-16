import prisma from './prisma.client';
import { Event } from '@prisma/client';

export class EventRepository {
  /**
   * Optimistically decrements the available tickets for an event.
   * Throws an error or returns null if the version mismatch occurs,
   * completely preventing race conditions.
   * 
   * @param eventId 
   * @param expectedVersion The version fetched prior to this operation
   * @returns Updated Event on success, or null on OCC failure.
   */
  async purchaseTicket(eventId: string, expectedVersion: number): Promise<Event | null> {
    try {
      const updatedEvent = await prisma.event.update({
        where: {
          id: eventId,
          version: expectedVersion, // Optimistic Concurrency Control Check
          availableTickets: {
            gt: 0, // Ensure tickets are available at DB level
          },
        },
        data: {
          availableTickets: {
            decrement: 1,
          },
          version: {
            increment: 1,
          },
        },
      });
      return updatedEvent;
    } catch (error: any) {
      // Prisma throws P2025 when no record is found matching the where clause
      // This happens if the version changed, or availableTickets is 0
      if (error.code === 'P2025') {
        return null; // Return null to indicate conflict/sold out
      }
      throw error;
    }
  }

  /**
   * Find an event by its ID to get its current state and version.
   * 
   * @param eventId 
   * @returns Event | null
   */
  async findById(eventId: string): Promise<Event | null> {
    return prisma.event.findUnique({
      where: { id: eventId }
    });
  }
}
