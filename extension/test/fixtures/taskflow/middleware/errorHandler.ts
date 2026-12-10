import { NextFunction, Request, Response } from 'express';
import { logger } from '../utils/logger';

export const handleErrors = (err: Error, _req: Request, res: Response, _next: NextFunction): void => {
  logger.error({ err }, 'request failed');
  res.status(500).json({ error: 'internal error' });
};
