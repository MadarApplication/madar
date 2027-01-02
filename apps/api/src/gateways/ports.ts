/** What the API needs from outside. Tests replace the auth service; the SQL is always real. */
import type { DocumentType } from '@madar/contracts';
import type { Bytes } from '../lib/file-check';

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

/**
 * Where files are kept. There is deliberately no way here to change or delete a kept document
 * (BR-38): only the copy that was waiting for its scan can be thrown away.
 */
export interface FileStore {
  /** Puts a new file where no link can reach it. */
  quarantine(id: string, file: Bytes, type: DocumentType): Promise<void>;
  /** Null when it is no longer there. */
  readQuarantined(id: string): Promise<Bytes | null>;
  discardQuarantined(id: string): Promise<void>;
  /** Copies a clean file to where links can be made. Repeating it is safe. */
  keep(id: string): Promise<void>;
  /** A kept file itself, for a picture that is served from our own address. */
  read(id: string): Promise<Bytes | null>;
  /** A link that downloads a kept file under this name, for a short time. */
  link(id: string, fileName: string, seconds: number): Promise<string>;
}

export interface ScanReport {
  verdict: 'clean' | 'infected' | 'locked';
  /** What was found. Null when clean. */
  finding: string | null;
  engine: string;
  signaturesAt: string;
}
export interface Scanner {
  /** Throws `ScannerUnavailable` unless the scanner gave a clear answer. */
  scan(file: Bytes): Promise<ScanReport>;
}
export class ScannerUnavailable extends Error {
  override readonly name = 'ScannerUnavailable';
}

export interface HumanCheck {
  /** `unavailable`: the checker could not be asked, which says nothing about the visitor. */
  verify(token: string, ip: string | null): Promise<'passed' | 'failed' | 'unavailable'>;
}
