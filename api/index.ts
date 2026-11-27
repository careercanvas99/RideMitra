import type { IncomingMessage, ServerResponse } from 'http';
import type { Express } from 'express';
import { createExpressApp } from '../server.ts';

declare global {
  var _rideMitraVercelApp: Promise<Express> | undefined;
}

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  if (!global._rideMitraVercelApp) {
    global._rideMitraVercelApp = createExpressApp({ includeFrontendMiddleware: false });
  }
  const app = await global._rideMitraVercelApp;
  return app(req as Parameters<Express>[0], res as Parameters<Express>[1]);
}
