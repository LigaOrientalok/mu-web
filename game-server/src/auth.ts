import jwt from 'jsonwebtoken';

export interface TokenPayload { sub: string; username: string }

export function verifyToken(token: string, secret = process.env.JWT_SECRET || 'dev-secret-change-me'): TokenPayload {
  const decoded = jwt.verify(token, secret) as TokenPayload;
  if (!decoded.sub || !decoded.username) throw new Error('Token inválido');
  return decoded;
}
