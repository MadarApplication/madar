import type { Channels, Webhooks } from './channels';
import type { Env } from './env';
import type { AuthService, Database, FileStore, Scanner } from './gateways/ports';
import type { Log } from './lib/logger';

/** `public` is the customer site and `staff` the staff site. They never share cookies (ADR-014). */
export type Surface = 'public' | 'staff';

export interface RequestInfo {
  requestId: string;
  clientIp: string | null;
}

/** Everything the application needs from outside, so that tests can supply their own. */
export interface Services {
  env: Env;
  log: Log;
  channels: Channels;
  webhooks: Webhooks;
  files: FileStore;
  scanner: Scanner;
  database(request: RequestInfo): Database;
  auth(request: RequestInfo): AuthService;
}

export interface AppContext {
  Variables: RequestInfo & {
    surface: Surface;
    services: Services;
    db: Database;
    auth: AuthService;
  };
}
