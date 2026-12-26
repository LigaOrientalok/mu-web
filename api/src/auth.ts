import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';

export interface TokenPayload {
  sub: string;
  username: string;
}

export function signToken(payload: TokenPayload, secret = process.env.JWT_SECRET || 'dev-secret-change-me', expiresIn = process.env.JWT_EXPIRES_IN || '7d'): string {
  return jwt.sign(payload, secret, { expiresIn } as jwt.SignOptions);
}

export function verifyToken(token: string, secret = process.env.JWT_SECRET || 'dev-secret-change-me'): TokenPayload {
  const decoded = jwt.verify(token, secret) as TokenPayload;
  if (!decoded.sub || !decoded.username) throw new Error('Token inválido');
  return decoded;
}

export function authMiddleware(secret?: string) {
  return (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) { res.status(401).json({ error: 'Se requiere autenticación' }); return; }
    try {
      (req as any).auth = verifyToken(token, secret);
      next();
    } catch {
      res.status(401).json({ error: 'Token inválido o expirado' });
    }
  };
}
