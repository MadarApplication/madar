'use client';
import {
  DOCUMENT_MAX_BYTES,
  DOCUMENT_TYPES,
  type DocumentKind,
  documentLink,
  documentView,
  type DocumentView,
  type UploadQuery,
} from '@madar/contracts';
import { Button, DateText, FilePicker, FileRow, FileSize, Ltr, Notice, type Tone } from '@madar/ui';
import { Download, ScanSearch, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useFailureText, useWords } from '../i18n/words';
import { api } from '../lib/api';
import { uploadDocument } from '../lib/upload';

/** What is happening right now. The document itself says how it stands. */
export type Step =
  | null
  | { kind: 'sending'; sent: number }
  | { kind: 'checking' }
  | { kind: 'failed'; error: Error };

/** The place of one paper in a record: upload it, follow its scan, open it, bring a newer one. */
export function DocumentSlot({
  recordType,
  recordId,
  kind,
  document,
  title,
  readOnly = false,
  onChange,
}: Pick<UploadQuery, 'recordType' | 'recordId'> & {
  kind: DocumentKind;
  /** The newest version. */
  document: DocumentView | null;
  /** Where one kind has several files. */
  title?: string;
  /** It can be opened, and nothing can be uploaded. */
  readOnly?: boolean;
  onChange: (document: DocumentView) => void;
}) {
  const [step, setStep] = useState<Step>(null);
  const [opening, setOpening] = useState(false);
  const sending = useRef<AbortController>(null);
  useEffect(() => () => sending.current?.abort(), []);

  async function check(id: string) {
    setStep({ kind: 'checking' });
    onChange(await api('POST', `/documents/${id}/finalize`, documentView));
    setStep(null);
  }
  const failed = (error: unknown) => setStep({ kind: 'failed', error: error as Error });

  async function send(file: File) {
    const current = new AbortController();
    sending.current = current;
    setStep({ kind: 'sending', sent: 0 });
    try {
      const target = { recordType, recordId, kind, ...(document && { replaces: document.id }) };
      const uploaded = await uploadDocument(
        target,
        file,
        (sent) => setStep({ kind: 'sending', sent }),
        current.signal,
      );
      onChange(uploaded);
      await check(uploaded.id);
    } catch (error) {
      if (current.signal.aborted) setStep(null);
      else failed(error);
    }
  }

  async function open(id: string) {
    setOpening(true);
    try {
      const { url } = await api('GET', `/documents/${id}/url`, documentLink);
      setStep(null);
      // It arrives as a download, so the page stays.
      window.location.assign(url);
    } catch (error) {
      failed(error);
    } finally {
      setOpening(false);
    }
  }

  return (
    <DocumentCard
      kind={kind}
      document={document}
      {...(title && { title })}
      readOnly={readOnly}
      step={step}
      opening={opening}
      onFile={(file) => void send(file)}
      onStop={() => sending.current?.abort()}
      onCheck={() => document && void check(document.id).catch(failed)}
      onOpen={() => document && void open(document.id)}
    />
  );
}

const NOTHING = () => undefined;
const TONES: Record<DocumentView['state'], Tone> = {
  scanning: 'warning',
  available: 'success',
  infected: 'danger',
  locked: 'warning',
  erased: 'neutral',
};

/** The same without its calls, so that the design page can show every state. */
export function DocumentCard({
  kind,
  document,
  title,
  readOnly = false,
  step,
  opening = false,
  onFile = NOTHING,
  onStop = NOTHING,
  onCheck = NOTHING,
  onOpen = NOTHING,
}: {
  kind: DocumentKind;
  document: DocumentView | null;
  title?: string;
  readOnly?: boolean;
  step: Step;
  opening?: boolean;
  onFile?: (file: File) => void;
  onStop?: () => void;
  onCheck?: () => void;
  onOpen?: () => void;
}) {
  const { documents: words, join } = useWords();
  const failureText = useFailureText();
  const name = title ?? words.kinds[kind];
  const state = document?.state;
  const busy = step?.kind === 'sending' || step?.kind === 'checking';

  const status: { tone: Tone; label: string } = busy
    ? { tone: 'info', label: words[step.kind] }
    : state
      ? { tone: TONES[state], label: words[state === 'scanning' ? 'waiting' : state] }
      : step
        ? { tone: 'danger', label: words.failed }
        : { tone: 'neutral', label: words.none };

  const picker = (label: string, look: 'area' | 'button') => (
    <FilePicker
      label={label}
      look={look}
      accept={Object.keys(DOCUMENT_TYPES).filter((t) => kind !== 'photo' || t.startsWith('image/'))}
      {...(look === 'area' && {
        hint: words[kind === 'photo' ? 'photoRules' : 'rules'](DOCUMENT_MAX_BYTES / 1024 ** 2),
      })}
      onFile={onFile}
    />
  );
  return (
    <FileRow
      title={name}
      image={document?.mediaType.startsWith('image/') ?? false}
      status={status}
      {...(step?.kind === 'sending' && { progress: step.sent })}
      meta={
        document && (
          <>
            <p>
              <Ltr>{document.refNo}</Ltr>
              {join}
              <FileSize bytes={document.size} />
            </p>
            <p>
              {words.uploadedBy(document.uploadedBy ?? words.theOwner)}
              {join}
              <DateText value={document.uploadedAt} as="time" />
            </p>
          </>
        )
      }
      actions={
        step?.kind === 'sending' ? (
          <Button size="sm" onClick={onStop}>
            <X aria-hidden />
            {words.stop}
          </Button>
        ) : busy ? null : state === 'available' ? (
          <>
            <Button size="sm" loading={opening} onClick={onOpen} title={words.openNote}>
              <Download aria-hidden />
              {words.open}
            </Button>
            {!readOnly && picker(words.replace, 'button')}
          </>
        ) : state === 'scanning' ? (
          <Button size="sm" onClick={onCheck}>
            <ScanSearch aria-hidden />
            {words.checkAgain}
          </Button>
        ) : null
      }
    >
      {step?.kind === 'failed' && <Notice tone="danger" title={failureText(step.error)} />}
      {!busy && (
        <>
          {state === 'scanning' && <p className="text-caption text-muted">{words.waitingText}</p>}
          {(state === 'infected' || state === 'locked' || state === 'erased') && (
            <p className="text-caption">{words[`${state}Text`]}</p>
          )}
          {!state && !readOnly && picker(words.upload(name), 'area')}
          {(state === 'infected' || state === 'locked') && !readOnly && picker(words.clean, 'area')}
        </>
      )}
    </FileRow>
  );
}
