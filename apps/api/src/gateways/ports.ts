/** What the API needs from outside. Tests replace the auth service; the SQL is always real. */

export interface Database {
  /** Calls an `api` function with the server's secret key. */
  asService<T>(fn: string, args?: Record<string, unknown>): Promise<T>;
  /** Calls an `api` function as the signed-in person, so RLS and permissions apply. */
  asUser<T>(accessToken: string, fn: string, args?: Record<string, unknown>): Promise<T>;
  /** Calls an `api` function that visitors may use. */
  asVisitor<T>(fn: string, args?: Record<string, unknown>): Promise<T>;
  /** Reads an `api` view that visitors may use. */
  readPublic<T>(view: string, columns: string): Promise<T[]>;
}

export interface Session {
  accessToken: string;
  refreshToken: string;
}

export interface Factor {
  id: string;
  verified: boolean;
}

export interface AuthService {
  /** Opens a session for a person whose code was already checked. Returns the auth user too. */
  openSession(loginKey: string): Promise<Session & { authUserId: string }>;
  /** Null when the refresh token is no longer valid. */
  refresh(refreshToken: string): Promise<Session | null>;
  signOut(accessToken: string): Promise<void>;
  /** Removes a login with all its sessions and factors. Fine when it is already gone. */
  removeLogin(authUserId: string): Promise<void>;
  listTotpFactors(accessToken: string): Promise<Factor[]>;
  enrolTotp(
    session: Session,
  ): Promise<{ factorId: string; secret: string; uri: string; qrCode: string }>;
  /** Null when the code is wrong. */
  verifyTotp(session: Session, factorId: string, code: string): Promise<Session | null>;
}
