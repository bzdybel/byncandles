import type { Env } from '../config/env.ts';
import type { Services } from '../services/init.ts';
import type { Defer } from '../utils/ports.ts';

export interface HandlerContext {
  request: Request;
  url: URL;
  env: Env;
  services: Services;
  /** Path parameters from the router, e.g. { id }. */
  params: Record<string, string>;
  /** Work after the response is sent (ExecutionContext.waitUntil) - the client does not wait for it to finish. */
  defer: Defer;
}

export type Handler = (ctx: HandlerContext) => Promise<Response>;
