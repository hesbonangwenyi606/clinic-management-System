import { randomUUID } from 'node:crypto';
import { isIPv4 } from 'node:net';
import { requestCorrelation } from './prisma/audit-event';
import { PrivateExceptionFilter } from './common/private-exception.filter';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { sessionIdleSeconds } from './auth/session';
import cookieParser from 'cookie-parser';
import { NextFunction, Request, Response } from 'express';
import { observeRequest } from './health/operational-metrics';

export function configureApp(app: INestApplication) {
  sessionIdleSeconds();
  const webOrigins = (process.env.CMS_WEB_ORIGIN ?? 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  if (!webOrigins.length)
    throw new Error(
      'CMS_WEB_ORIGIN must contain at least one allowed web origin.',
    );
  const proxyHops = Number(process.env.CMS_TRUST_PROXY_HOPS ?? 0);
  if (!Number.isInteger(proxyHops) || proxyHops < 0 || proxyHops > 10)
    throw new Error(
      'CMS_TRUST_PROXY_HOPS must be an integer between 0 and 10.',
    );
  const proxyAddress = process.env.CMS_TRUST_PROXY_ADDRESS;
  if (proxyAddress && (proxyHops !== 1 || !isIPv4(proxyAddress)))
    throw new Error(
      'CMS_TRUST_PROXY_ADDRESS requires one trusted IPv4 proxy hop.',
    );
  app
    .getHttpAdapter()
    .getInstance()
    .set(
      'trust proxy',
      proxyAddress
        ? (ip: string, hop: number) =>
            hop === 0 &&
            (ip === proxyAddress || ip === `::ffff:${proxyAddress}`)
        : proxyHops,
    );
  app.setGlobalPrefix('api/v1');
  app.use((_: Request, response: Response, next: NextFunction) => {
    const id = randomUUID();
    response.setHeader('X-Request-Id', id);
    requestCorrelation.run(id, next);
  });
  app.use((request: Request, response: Response, next: NextFunction) => {
    observeRequest(request, response);
    next();
  });
  app.use(cookieParser());
  app.enableCors({
    origin: webOrigins,
    credentials: true,
    exposedHeaders: ['X-Request-Id'],
  });
  app.useGlobalFilters(new PrivateExceptionFilter());
  app.use((request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('X-Frame-Options', 'DENY');
    response.setHeader(
      'Permissions-Policy',
      'camera=(), microphone=(), geolocation=()',
    );
    if (process.env.NODE_ENV === 'production' && request.secure)
      response.setHeader('Strict-Transport-Security', 'max-age=31536000');
    const unsafe = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method);
    const callback =
      request.method === 'POST' &&
      /^\/api\/v1\/mpesa\/callback\/[a-f0-9]{64}$/.test(request.path);
    let origin = request.headers.origin;
    if (!origin && request.headers.referer) {
      try {
        origin = new URL(request.headers.referer).origin;
      } catch {
        origin = 'invalid';
      }
    }
    const backgroundRead =
      request.method === 'GET' &&
      /^\/api\/v1\/(patients\/reception-alerts|mpesa\/consultation\/[^/]+)\/?$/i.test(
        request.path,
      );
    response.locals.trustedSessionActivity =
      !backgroundRead &&
      (origin
        ? webOrigins.includes(origin)
        : request.headers['sec-fetch-site'] === 'same-origin');
    if (unsafe && !callback) {
      const requireOrigin =
        !!request.cookies?.cms_session ||
        request.path.toLowerCase().startsWith('/api/v1/auth/');
      if (
        (origin && !webOrigins.includes(origin)) ||
        (requireOrigin && !origin)
      ) {
        response
          .status(403)
          .json({ statusCode: 403, message: 'Request origin is not allowed.' });
        return;
      }
    }
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  return app;
}
