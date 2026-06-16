import { Request, Response, NextFunction } from 'express';
import { TicketService } from '../services/ticket.service';
import { HttpStatusCode } from '../utils/errors/app.error';

export class TicketController {
  private ticketService: TicketService;

  constructor() {
    this.ticketService = new TicketService();
  }

  public purchaseTicket = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const { eventId, userId } = req.body;

      const ticket = await this.ticketService.purchaseTicket(eventId, userId);

      res.status(HttpStatusCode.Ok).json({
        success: true,
        message: 'Ticket purchased successfully',
        data: ticket
      });
    } catch (error) {
      next(error);
    }
  };
}
