import { connect } from 'cloudflare:sockets';
import type { WorkerEnv } from '../env';
import { clamdScanner } from './clamd';
import { type Scanner, ScannerUnavailable } from './ports';

/** When staging exists, its container port is passed to `clamdScanner` here (D-22). */
export function scannerOf({ SCANNER_ADDRESS: address }: WorkerEnv): Scanner {
  if (address) return clamdScanner(() => connect(address));
  return { scan: () => Promise.reject(new ScannerUnavailable('No scanner is configured')) };
}
