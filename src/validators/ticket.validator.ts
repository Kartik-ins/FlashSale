import { z } from 'zod';

export const purchaseTicketSchema = z.object({
  body: z.object({
    eventId: z.string({
      required_error: 'eventId is required',
    }).uuid('eventId must be a valid UUID'),
    userId: z.string({
      required_error: 'userId is required',
    }).uuid('userId must be a valid UUID'),
  }),
});
