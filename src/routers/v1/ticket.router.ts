import express from 'express';
import { TicketController } from '../../controllers/ticket.controller';
import { validate } from '../../middlewares/validate.middleware';
import { purchaseTicketSchema } from '../../validators/ticket.validator';

const ticketRouter = express.Router();
const ticketController = new TicketController();

// POST /api/v1/tickets/purchase
ticketRouter.post(
  '/purchase',
  validate(purchaseTicketSchema),
  ticketController.purchaseTicket
);

export default ticketRouter;
