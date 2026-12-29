import 'express';

export interface AuthenticatedUser {
  id: string;
  username: string;
}

declare module 'express-serve-static-core' {
  interface Request {
    requestId?: string;
    user?: AuthenticatedUser;
  }
}
