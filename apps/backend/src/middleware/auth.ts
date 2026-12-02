import type { FastifyReply, FastifyRequest } from 'fastify';
import { verifySessionToken, type SessionPayload } from '../services/jwt.service.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: SessionPayload;
  }
}

export function createAuthPreHandler(jwtSecret: string) {
  return async function authenticate(
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> {
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      reply.unauthorized('Missing or invalid Authorization header');
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    if (!token) {
      reply.unauthorized('Missing bearer token');
      return;
    }

    try {
      request.authUser = await verifySessionToken(token, jwtSecret);
    } catch {
      reply.unauthorized('Invalid or expired session token');
    }
  };
}
