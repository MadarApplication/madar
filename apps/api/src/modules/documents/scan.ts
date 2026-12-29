import { DOCUMENT_MAX_BYTES } from '@madar/contracts';
import type { Services } from '../../context';
import { type Database, ScannerUnavailable } from '../../gateways/ports';
import { measure } from '../../lib/file-check';
import { expectOk, type Outcome } from '../../lib/outcome';

type Tools = Pick<Services, 'files' | 'scanner' | 'log'>;

/** Tidying up may fail without harm: nobody can open what is in quarantine. */
export async function discard({ files, log }: Tools, requestId: string, id: string) {
  await files
    .discardQuarantined(id)
    .catch((error: unknown) =>
      log('error', 'document.quarantine_not_cleared', { requestId, id, error }),
    );
}

/**
 * Scans what waits in quarantine. Safe to repeat from any point where it stopped.
 * `missing`: another run finished the scan a moment ago and cleared the file.
 */
export async function scanWaiting(
  tools: Tools,
  db: Pick<Database, 'asService'>,
  requestId: string,
  { id, sha256: registered }: { id: string; sha256: string },
): Promise<'done' | 'missing' | 'unavailable'> {
  const { files, log, scanner } = tools;
  const waiting = await files.readQuarantined(id);
  if (!waiting) return 'missing';
  const measured = measure(waiting, DOCUMENT_MAX_BYTES);
  let report;
  try {
    report = await scanner.scan(measured.stream);
  } catch (error) {
    if (!(error instanceof ScannerUnavailable)) throw error;
    // The file stays closed, and the next run tries again.
    log('error', 'document.scan_unavailable', { requestId, id, error, cause: error.cause });
    return 'unavailable';
  }
  const { sha256 } = measured.result();
  if (report.verdict === 'clean' && sha256 === registered) await files.keep(id);
  // The database compares the fingerprint again, and refuses a verdict about other bytes.
  expectOk(
    await db.asService<Outcome<object>>('record_document_scan', {
      p_document: id,
      p_sha256: sha256,
      p_verdict: report.verdict,
      p_finding: report.finding,
      p_engine: report.engine,
      p_signatures_at: report.signaturesAt,
    }),
  );
  if (report.verdict === 'clean') await discard(tools, requestId, id);
  return 'done';
}
