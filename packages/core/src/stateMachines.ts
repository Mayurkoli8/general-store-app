/** Order and trip lifecycles. Enforced on the device and again on the server at sync time. */

export const ORDER_STATUSES = [
  'DRAFT',
  'CONFIRMED',
  'PENDING_PREPARATION',
  'READY_FOR_DELIVERY',
  'ASSIGNED_TO_DELIVERY',
  'PARTIALLY_DELIVERED',
  'DELIVERED',
  'CANCELLED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

const ORDER_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  DRAFT: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PENDING_PREPARATION', 'READY_FOR_DELIVERY', 'ASSIGNED_TO_DELIVERY', 'CANCELLED'],
  PENDING_PREPARATION: ['READY_FOR_DELIVERY', 'ASSIGNED_TO_DELIVERY', 'CANCELLED'],
  READY_FOR_DELIVERY: ['ASSIGNED_TO_DELIVERY', 'CANCELLED'],
  // Back to READY when taken off a trip or not delivered at all.
  ASSIGNED_TO_DELIVERY: ['DELIVERED', 'PARTIALLY_DELIVERED', 'READY_FOR_DELIVERY', 'CANCELLED'],
  PARTIALLY_DELIVERED: [],
  DELIVERED: [],
  CANCELLED: [],
};

/** Statuses whose lines may still be edited by orders.edit. Later changes go through the delivery bill. */
export const ORDER_EDITABLE: readonly OrderStatus[] = ['DRAFT', 'CONFIRMED', 'PENDING_PREPARATION', 'READY_FOR_DELIVERY'];

/** Statuses that hold (reserve) stock in the store until loaded onto a vehicle. */
export const ORDER_RESERVING: readonly OrderStatus[] = [
  'CONFIRMED',
  'PENDING_PREPARATION',
  'READY_FOR_DELIVERY',
  'ASSIGNED_TO_DELIVERY',
];

/** Orders a trip may pick up for a village. */
export const ORDER_DELIVERABLE: readonly OrderStatus[] = ['CONFIRMED', 'PENDING_PREPARATION', 'READY_FOR_DELIVERY'];

export const TRIP_STATUSES = ['PLANNED', 'LOADED', 'IN_PROGRESS', 'CLOSED', 'CANCELLED'] as const;
export type TripStatus = (typeof TRIP_STATUSES)[number];

const TRIP_TRANSITIONS: Record<TripStatus, readonly TripStatus[]> = {
  PLANNED: ['LOADED', 'CANCELLED'],
  LOADED: ['IN_PROGRESS', 'CLOSED'],
  IN_PROGRESS: ['CLOSED'],
  CLOSED: [],
  CANCELLED: [],
};

export const BILL_STATUSES = ['PENDING', 'DELIVERED', 'PARTIAL', 'NOT_DELIVERED'] as const;
export type BillStatus = (typeof BILL_STATUSES)[number];

const BILL_TRANSITIONS: Record<BillStatus, readonly BillStatus[]> = {
  PENDING: ['DELIVERED', 'PARTIAL', 'NOT_DELIVERED'],
  DELIVERED: [],
  PARTIAL: [],
  NOT_DELIVERED: [],
};

export const PURCHASE_STATUSES = ['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];

const PURCHASE_TRANSITIONS: Record<PurchaseStatus, readonly PurchaseStatus[]> = {
  DRAFT: ['ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'],
  ORDERED: ['PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED'],
  PARTIALLY_RECEIVED: ['PARTIALLY_RECEIVED', 'RECEIVED'],
  RECEIVED: [],
  CANCELLED: [],
};

export const STATE_MACHINES = {
  sales_orders: ORDER_TRANSITIONS,
  delivery_trips: TRIP_TRANSITIONS,
  delivery_bills: BILL_TRANSITIONS,
  purchases: PURCHASE_TRANSITIONS,
} as const satisfies Record<string, Record<string, readonly string[]>>;

export type MachineName = keyof typeof STATE_MACHINES;

export class TransitionError extends Error {
  constructor(
    public readonly machine: string,
    public readonly from: string,
    public readonly to: string,
  ) {
    super(`${machine}: cannot change status from ${from} to ${to}`);
  }
}

export function canTransition(machine: MachineName, from: string, to: string): boolean {
  if (from === to) return true; // idempotent re-send
  const table = STATE_MACHINES[machine] as Record<string, readonly string[]>;
  return (table[from] ?? []).includes(to);
}

export function assertTransition(machine: MachineName, from: string, to: string): void {
  if (!canTransition(machine, from, to)) throw new TransitionError(machine, from, to);
}
