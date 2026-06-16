import express from 'express';
import { serverConfig } from './config';
import v1Router from './routers/v1/index.router';
import { appErrorHandler, genericErrorHandler } from './middlewares/error.middleware';
import logger from './config/logger.config';
import { attachCorrelationIdMiddleware } from './middlewares/correlation.middleware';
import { cacheService } from './services/cache.service';
import { queueService } from './services/queue.service';
const app = express();
 
app.use(express.json());

// Correlation ID middleware tag logs with a unique UUID per request lifecycle to allow distributed request tracing
app.use(attachCorrelationIdMiddleware);
app.use('/api/v1', v1Router); 

// appErrorHandler handles custom operational errors (e.g. NotFoundError, ConflictError)
app.use(appErrorHandler);
// genericErrorHandler acts as a catch-all safety net for unhandled system exceptions (e.g. database disconnects)
app.use(genericErrorHandler);

async function startServer() {
    try {
        await cacheService.warmUp();
        
        const server = app.listen(serverConfig.PORT, () => {
            logger.info(`Server is running on http://localhost:${serverConfig.PORT}`);
            logger.info(`Press Ctrl+C to stop the server.`);
        });

        const gracefulShutdown = async (signal: string) => {
            logger.info(`Received ${signal}. Starting graceful shutdown...`);
            
            server.close(() => {
                logger.info('HTTP server closed.');
            });

            try {
                await queueService.shutdown();
                await cacheService.shutdown();
                logger.info('All background services shut down successfully.');
                process.exit(0);
            } catch (error: any) {
                logger.error(`Error during graceful shutdown: ${error.message}`);
                process.exit(1);
            }
        };

        process.on('SIGINT', () => gracefulShutdown('SIGINT'));
        process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));

    } catch (error: any) {
        logger.error(`Critical error starting server: ${error.message}`);
        process.exit(1);
    }
}

startServer();
