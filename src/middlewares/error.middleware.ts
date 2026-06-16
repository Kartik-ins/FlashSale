import { NextFunction, Request, Response } from "express";
import { AppError, getHttpStatusMessage, HttpStatusCode } from "../utils/errors/app.error";

export const appErrorHandler = (err: AppError, req: Request, res: Response, next: NextFunction) => {

    console.log(err);

    res.status(err.statusCode).json({
        success: false,
        message: err.message
    });
}

export const genericErrorHandler = (err: Error, req: Request, res: Response, next: NextFunction) => {
    console.log(err);

    res.status(HttpStatusCode.InternalServerError).json({
        success: false,
        message: getHttpStatusMessage(HttpStatusCode.InternalServerError)
    });
}