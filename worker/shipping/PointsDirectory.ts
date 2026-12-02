/**
 * Whether the parcel locker exists - checked BEFORE payment. A typo in a manually entered code would mean
 * a paid order for which ShipX refuses to create a shipment.
 * Public InPost points API (no token). An API outage does not block the order - we return `null` ("unknown").
 */
import { callProvider, defaultFetch } from '../utils/providerHttp.ts';

export interface PointsDirectory {
  /** true = exists, false = no such point, null = could not be checked. */
  exists(pointId: string): Promise<boolean | null>;
}

const POINTS_TIMEOUT_MS = 3_000;

export class InPostPoints implements PointsDirectory {
  private readonly fetchFn: typeof fetch;
  constructor(fetchFn: typeof fetch = defaultFetch) {
    this.fetchFn = fetchFn;
  }

  async exists(pointId: string): Promise<boolean | null> {
    try {
      const { status } = await callProvider(
        'inpost_points',
        `https://api-shipx-pl.easypack24.net/v1/points/${encodeURIComponent(pointId)}`,
        { method: 'GET' },
        this.fetchFn,
        POINTS_TIMEOUT_MS,
      );
      if (status === 200) return true;
      if (status === 404) return false;
      return null;
    } catch {
      return null;
    }
  }
}

/** MOCK_INPOST=1 - every code is valid. */
export const PointsNoop: PointsDirectory = { exists: async () => true };
