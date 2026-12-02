/**
 * InPost ShipX: parcel locker shipment created after the order is paid.
 * It shows up in Parcel Manager (Manager Paczek) - the shop prints the label (and pays for it if the account has no contract).
 * Documentation: https://dokumentacja-inpost.atlassian.net/wiki/spaces/PL/pages/622754/API+ShipX
 */
import * as z from 'zod/mini';
import { callProvider, defaultFetch, expectResponse } from '../utils/providerHttp.ts';
import type { ShipmentInput, ShipmentResult, ShippingProvider } from './ShippingProvider.ts';

export interface ShipXConfig {
  token: string;
  organizationId: string;
  sandbox: boolean;
  /** small (A), medium (B), large (C) */
  parcelTemplate: string;
  /** parcel_locker | dispatch_order | pop */
  sendingMethod: string;
}

export const shipxHost = (sandbox: boolean) => (sandbox ? 'https://sandbox-api-shipx-pl.easypack24.net' : 'https://api-shipx-pl.easypack24.net');

/** Pure function: request body (separate - for tests and logs). */
export function shipmentBody(cfg: Pick<ShipXConfig, 'parcelTemplate' | 'sendingMethod'>, o: ShipmentInput) {
  const [first, ...rest] = o.customerName.trim().split(/\s+/);
  return {
    receiver: { first_name: first, last_name: rest.join(' '), email: o.email, phone: o.phone },
    parcels: { template: cfg.parcelTemplate },
    custom_attributes: { target_point: o.deliveryPointId, sending_method: cfg.sendingMethod },
    service: 'inpost_locker_standard',
    reference: o.orderNumber,
  };
}

const shipmentResponse = z.object({ id: z.union([z.int(), z.string()]), status: z.optional(z.string()) });

export class ShipXProvider implements ShippingProvider {
  readonly name = 'inpost_shipx';
  private readonly cfg: ShipXConfig;
  private readonly fetchFn: typeof fetch;

  constructor(cfg: ShipXConfig, fetchFn: typeof fetch = defaultFetch) {
    this.cfg = cfg;
    this.fetchFn = fetchFn;
  }

  async createShipment(input: ShipmentInput): Promise<ShipmentResult> {
    const res = await callProvider(
      this.name,
      `${shipxHost(this.cfg.sandbox)}/v1/organizations/${this.cfg.organizationId}/shipments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${this.cfg.token}` },
        body: JSON.stringify(shipmentBody(this.cfg, input)),
      },
      this.fetchFn,
    );
    // The whole response goes into the error: ShipX describes in `details` which field it rejected (e.g. a wrong parcel locker code).
    const json = expectResponse(this.name, 'create shipment', res, shipmentResponse);
    return { id: String(json.id), status: json.status ?? 'created' };
  }
}
