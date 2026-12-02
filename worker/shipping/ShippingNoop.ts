/** Mock shipping (MOCK_INPOST=1) - returns a fake ID, creates nothing in InPost. */
import type { ShipmentInput, ShipmentResult, ShippingProvider } from './ShippingProvider.ts';

export class ShippingNoop implements ShippingProvider {
  readonly name = 'noop';
  async createShipment(input: ShipmentInput): Promise<ShipmentResult> {
    return { id: `mock-${input.orderNumber}`, status: 'created' };
  }
}
