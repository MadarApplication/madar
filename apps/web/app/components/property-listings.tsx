'use client';
import {
  type Listing,
  listingChanged,
  type ListingState,
  type Property,
  propertyListings,
} from '@madar/contracts';
import {
  Button,
  DateText,
  Dialog,
  Money,
  Notice,
  Panel,
  StatusTag,
  type Tone,
  useToast,
} from '@madar/ui';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ImagePlus, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useWords } from '../i18n/words';
import { api } from '../lib/api';
import { Failure } from './form-parts';
import { addPhoto } from './listing-photos';
import { useConsent } from './property-consent';
import { useScopeName } from './property-view';
import { ListingCard } from './public-listing-card';
import { listingFacts } from './public-listing-text';

const TONES: Record<ListingState, Tone> = {
  draft: 'neutral',
  published: 'success',
  paused: 'warning',
  reserved: 'warning',
  rented: 'neutral',
  sold: 'neutral',
  expired: 'danger',
};
const STAFF_PHOTOS = '/api/v1/listing-photos';

/** Runs one command on a listing, reloads what is shown, and only then says that it is done. */
function useListingCommand(message: string, onDone?: () => void) {
  const client = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (run: () => Promise<unknown>) => run(),
    // Also after a refusal: it may be refused because what is shown is old.
    onSettled: () =>
      Promise.all(
        ['listings', 'notifications'].map((key) => client.invalidateQueries({ queryKey: [key] })),
      ),
    onSuccess: () => {
      onDone?.();
      toast(message);
    },
  });
}
const post = (path: string, body?: unknown) => () => api('POST', path, listingChanged, body);

/** What the public sees of this property. Hidden from those the API refuses. */
export function ListingsPanel({ property: p }: { property: Property }) {
  const { listings: words } = useWords();
  const scopeName = useScopeName();
  // The version is in the key, so that a change of the property is followed here too.
  const { data } = useQuery({
    queryKey: ['listings', p.id, p.version, p.state],
    queryFn: () => api('GET', `/properties/${p.id}/listings`, propertyListings),
    retry: false,
  });
  const create = useListingCommand(words.created);
  if (!data) return null;
  // A sold property keeps its record, and offers nothing to do (BR-59).
  const can = p.sold ? { create: false, edit: false, price: false, publish: false } : data.can;
  if (data.listings.length === 0 && (p.state !== 'verified' || p.scopes.length === 0)) return null;
  return (
    <Panel title={words.title} flush>
      <p className="px-4.5 pb-3 text-caption text-muted">{words.about}</p>
      <ul className="divide-y divide-line border-t border-line">
        {p.scopes.map((scope) => {
          const found = data.listings.find((l) => l.scopeId === scope.id);
          return (
            <li key={scope.id} className="flex flex-col gap-3 px-4.5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{scopeName(scope)}</p>
                {found ? (
                  <StatusTag tone={TONES[found.state]}>{words.states[found.state]}</StatusTag>
                ) : (
                  can.create &&
                  p.state === 'verified' && (
                    <Button
                      size="sm"
                      loading={create.isPending}
                      onClick={() =>
                        create.mutate(post(`/properties/${p.id}/listings`, { scopeId: scope.id }))
                      }
                    >
                      {words.create}
                    </Button>
                  )
                )}
              </div>
              {found && <One property={p} listing={found} can={can} />}
            </li>
          );
        })}
      </ul>
      <div className="px-4.5 pb-3 empty:hidden">
        <Failure error={create.error} />
      </div>
    </Panel>
  );
}

interface Can {
  edit: boolean;
  price: boolean;
  publish: boolean;
}

function One({ property: p, listing: l, can }: { property: Property; listing: Listing; can: Can }) {
  const { listings: words } = useWords();
  const [open, setOpen] = useState<'preview' | 'publish' | null>(null);
  const price = useListingCommand(words.priceUpdated);
  const pause = useListingCommand(words.paused);
  const confirm = useListingCommand(words.confirmed);
  const live = l.state === 'published';
  const startable = l.state === 'draft' || l.state === 'paused';
  return (
    <>
      <p>
        <bdi dir="ltr" className="text-caption text-muted">
          {l.refNo}
        </bdi>{' '}
        {l.price ? <Money piastres={l.price} /> : <span>{words.noPrice}</span>}
      </p>
      {l.askedPrice && l.askedPrice !== l.price && (
        <Notice tone="warning" title={words.priceDiffers}>
          <p>
            <Money piastres={l.askedPrice} />
          </p>
          {can.price && (
            <Button
              size="sm"
              loading={price.isPending}
              onClick={() => price.mutate(post(`/listings/${l.id}/price`, { price: l.askedPrice }))}
            >
              {words.useAsked}
            </Button>
          )}
        </Notice>
      )}
      {live && l.publishedAt && (
        <p className="text-caption text-muted">
          {words.publishedBy(l.publishedBy ?? '')} <DateText value={l.publishedAt} />
          {l.confirmedAt && (
            <>
              {' · '}
              {words.confirmedOn} <DateText value={l.confirmedAt} />
            </>
          )}
        </p>
      )}
      {startable && l.blockers.length > 0 && (
        <ul className="list-disc ps-5 text-caption text-muted">
          {l.blockers.map((b) => (
            <li key={b}>{words.blockers[b]}</li>
          ))}
        </ul>
      )}
      <Photos property={p} listing={l} editable={can.edit && startable} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => setOpen('preview')}>
          {words.preview}
        </Button>
        {can.publish && startable && (
          <Button
            size="sm"
            variant="primary"
            disabled={l.blockers.length > 0}
            onClick={() => setOpen('publish')}
          >
            {words.publish}
          </Button>
        )}
        {can.publish && live && (
          <Button
            size="sm"
            loading={pause.isPending}
            onClick={() => pause.mutate(post(`/listings/${l.id}/pause`))}
          >
            {words.pause}
          </Button>
        )}
        {(can.publish || can.edit) && live && (
          <Button
            size="sm"
            variant="quiet"
            loading={confirm.isPending}
            onClick={() => confirm.mutate(post(`/listings/${l.id}/confirm`))}
          >
            {words.confirm}
          </Button>
        )}
        {live && (
          <Button size="sm" variant="quiet" asChild>
            <a href={`/listings/${l.slug}`} target="_blank" rel="noreferrer">
              {words.openPublic}
            </a>
          </Button>
        )}
      </div>
      <Failure error={price.error ?? pause.error ?? confirm.error} />
      <Dialog
        open={open === 'preview'}
        onOpenChange={(next) => !next && setOpen(null)}
        title={words.previewTitle}
        description={words.previewText}
        footer={<Button onClick={() => setOpen(null)}>{words.close}</Button>}
      >
        <Preview listing={l} />
      </Dialog>
      {open === 'publish' && <Publish property={p} listing={l} onClose={() => setOpen(null)} />}
    </>
  );
}

/** The public card and facts, made by the same code as the public page. It is in Arabic (D-31). */
function Preview({ listing: l }: { listing: Listing }) {
  const { listings: words } = useWords();
  return (
    <div dir="rtl" lang="ar" className="flex flex-col gap-3">
      <ListingCard listing={l.preview} photoBase={STAFF_PHOTOS} />
      {l.preview.photos.map((photo, i) => (
        <img
          key={photo.id}
          src={`${STAFF_PHOTOS}/${photo.id}`}
          alt={words.wholePhoto(i + 1)}
          width={photo.width}
          height={photo.height}
          className="h-auto w-full rounded-control border border-line"
        />
      ))}
      <dl className="text-caption">
        {listingFacts(l.preview).map((f) => (
          <div key={f.label} className="flex justify-between gap-4 border-t border-line py-1.5">
            <dt className="text-muted">{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Publish({
  property: p,
  listing: l,
  onClose,
}: {
  property: Property;
  listing: Listing;
  onClose: () => void;
}) {
  const { listings: words } = useWords();
  const { data: consent } = useConsent(p);
  const operation = p.scopes.find((s) => s.id === l.scopeId)?.operation;
  // BR-70: after a refused rate, the publisher also says that the owner accepts the advertising.
  const refused = consent?.operations.find((o) => o.operation === operation)?.state === 'refused';
  const [agreed, setAgreed] = useState(false);
  const run = useListingCommand(words.published, onClose);
  const box = useId();
  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={words.publishAsk}
      description={words.publishText}
      footer={
        <>
          <Button
            variant="primary"
            disabled={!agreed}
            loading={run.isPending}
            onClick={() =>
              run.mutate(
                post(`/listings/${l.id}/publish`, { version: l.version, ownerAgreed: true }),
              )
            }
          >
            {words.publish}
          </Button>
          <Button onClick={onClose}>{words.close}</Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Preview listing={l} />
        <label htmlFor={box} className="flex items-start gap-2">
          <input
            id={box}
            type="checkbox"
            className="mt-1.5 size-4 accent-current"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
          />
          {refused ? words.ownerRefused : words.ownerAgreed}
        </label>
        <Failure error={run.error} />
      </div>
    </Dialog>
  );
}

function Photos({
  property: p,
  listing: l,
  editable,
}: {
  property: Property;
  listing: Listing;
  editable: boolean;
}) {
  const { listings: words } = useWords();
  const add = useListingCommand(words.photoAdded);
  const remove = useListingCommand(words.photoRemoved);
  const unused = p.documents
    .filter((d) => d.kind === 'photo')
    .map((d, i) => ({ ...d, number: i + 1 }))
    .filter((d) => d.state === 'available' && !l.media.some((m) => m.documentId === d.id));
  if (l.media.length === 0 && !editable) return null;
  return (
    <div className="flex flex-col gap-2">
      {l.media.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {l.media.map((m, i) => (
            <li key={m.id} className="relative">
              {/* Served by the API with the session cookie. */}
              <img
                src={`${STAFF_PHOTOS}/${m.id}`}
                alt={words.photo(i + 1)}
                className="h-20 w-28 rounded-control border border-line object-cover"
              />
              {editable && (
                <Button
                  size="sm"
                  className="absolute end-1 top-1"
                  aria-label={words.removePhoto(i + 1)}
                  loading={remove.isPending}
                  onClick={() => remove.mutate(post(`/listings/${l.id}/photos/${m.id}/remove`))}
                >
                  <X aria-hidden />
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && unused.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {unused.map((d) => (
            <Button
              key={d.id}
              size="sm"
              variant="quiet"
              loading={add.isPending && add.variables !== undefined}
              onClick={() => add.mutate(() => addPhoto(l.id, d.id))}
            >
              <ImagePlus aria-hidden />
              {words.addPhoto(d.number)}
            </Button>
          ))}
        </div>
      )}
      <Failure error={add.error ?? remove.error} />
    </div>
  );
}
