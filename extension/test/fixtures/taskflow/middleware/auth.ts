import { NextFunction, Request, Response } from 'express';
import { loadConfig } from '../config/env';

export interface AuthUser {
  id: string;
  role: 'member' | 'admin';
}

export const requireUser = (req: Request, res: Response, next: NextFunction): void => {
  const token: string | undefined = req.cookies?.session;
  if (!token) {
    res.status(401).json({ error: 'not signed in' });
    return;
  }
  req.user = verifySession(token, loadConfig().jwtSecret);
  next();
};

const verifySession = (token: string, secret: string): AuthUser => {
  if (!token || !secret) {
    throw new Error('invalid session');
  }
  return { id: token.split('.')[0], role: 'member' };
};
