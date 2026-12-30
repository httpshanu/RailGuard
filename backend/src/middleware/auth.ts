import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { Repository } from '../db/repository';
import { Role } from '../types';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: Role;
}

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      user?: AuthenticatedUser;
    }
  }
}

export function requestIdMiddleware(req: Request, _res: Response, next: NextFunction): void {
  req.requestId = (req.headers['x-request-id'] as string) || uuidv4();
  next();
}

export function sendError(
  res: Response,
  req: Request,
  status: number,
  code: string,
  message: string
): void {
  res.status(status).json({
    code,
    message,
    requestId: req.requestId ?? uuidv4(),
  });
}

export function authenticateJwt(jwtSecret: string, repo: Repository) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      sendError(res, req, 401, 'UNAUTHORIZED', 'Missing or invalid Authorization header');
      return;
    }

    const token = authHeader.slice(7).trim();
    let decoded: { sub?: string; email?: string; role?: Role; type?: string };
    try {
      decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] }) as {
        sub?: string;
        email?: string;
        role?: Role;
        type?: string;
      };
    } catch {
      sendError(res, req, 401, 'UNAUTHORIZED', 'Invalid or expired token');
      return;
    }

    if (!decoded.sub || decoded.type !== 'access') {
      sendError(res, req, 401, 'UNAUTHORIZED', 'Invalid access token');
      return;
    }

    try {
      const user = await repo.findUserById(decoded.sub);
      if (!user || !user.active) {
        sendError(res, req, 401, 'UNAUTHORIZED', 'User not found or inactive');
        return;
      }

      req.user = {
        id: user.id,
        email: user.email,
        role: user.role,
      };
      next();
    } catch {
      sendError(res, req, 503, 'SERVICE_UNAVAILABLE', 'Database unavailable');
    }
  };
}

export function requireRole(...allowedRoles: Role[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      sendError(res, req, 401, 'UNAUTHORIZED', 'Authentication required');
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      sendError(res, req, 403, 'FORBIDDEN', 'Insufficient role permissions');
      return;
    }
    next();
  };
}
