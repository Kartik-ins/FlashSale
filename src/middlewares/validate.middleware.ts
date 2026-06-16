import { Request, Response, NextFunction } from 'express';
import { AnyZodObject, ZodError } from 'zod';
import { HttpStatusCode } from '../utils/errors/app.error';

export const validate = (schema: AnyZodObject) => 
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await schema.parseAsync({
        body: req.body,
        query: req.query,
        params: req.params,
      });
      return next();
    } catch (error) {
      if (error instanceof ZodError) {
        return res.status(HttpStatusCode.BadRequest).json({
          success: false,
          message: 'Validation failed',
          errors: error.errors
        });
      }
      return next(error);
    }
  };
