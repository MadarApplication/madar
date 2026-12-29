import type { PublicListing } from '@madar/contracts';
import { describe, expect, it } from 'vitest';
import { drawingOf } from '../app/components/public-listing-text';

const listing = (type: string) =>
  ({ type, heightM: null, frontageM: null, loadingDoors: null }) as PublicListing;

describe('the drawing that stands in for a photo', () => {
  it('invents no measurement for a listing that has none', () => {
    expect(drawingOf(listing('factory'))).toMatchObject({ kind: 'factory', heightM: null });
    expect(drawingOf(listing('shop'))).toEqual({ kind: 'shop', frontageM: null });
    expect(drawingOf(listing('industrial-land'))).toEqual({ kind: 'land', frontageM: null });
  });
});
