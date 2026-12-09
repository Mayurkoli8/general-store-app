import type { Paise } from './money';

/**
 * Party ledgers (PRD §14.3). Balances are always computed from entries, never stored as truth.
 *
 * Retailer: debit = they owe us more (opening balance, delivery bill); credit = they paid.
 *   balance = Σdebit − Σcredit   (positive → receivable)
 * Supplier: credit = we owe them more (purchase); debit = we paid.
 *   balance = Σcredit − Σdebit   (positive → payable)
 */
export type PartyType = 'RETAILER' | 'SUPPLIER';

export interface LedgerEntryLike {
  debit_paise: number;
  credit_paise: number;
  occurred_at?: string;
}

export function partyBalance(partyType: PartyType, entries: Iterable<LedgerEntryLike>): Paise {
  let d = 0;
  let c = 0;
  for (const e of entries) {
    d += e.debit_paise;
    c += e.credit_paise;
  }
  return partyType === 'RETAILER' ? d - c : c - d;
}

export interface LedgerRow<T extends LedgerEntryLike> {
  entry: T;
  balance: Paise;
}

/** Running balance for the ledger screen. Entries must already be in date order. */
export function runningLedger<T extends LedgerEntryLike>(partyType: PartyType, entries: T[]): LedgerRow<T>[] {
  let bal = 0;
  return entries.map((entry) => {
    bal += partyType === 'RETAILER' ? entry.debit_paise - entry.credit_paise : entry.credit_paise - entry.debit_paise;
    return { entry, balance: bal };
  });
}

/** Ledger entry sides for each business event, so every caller posts them the same way. */
export function ledgerSides(
  event: 'OPENING' | 'DELIVERY_BILL' | 'RETAIL_BILL' | 'PURCHASE' | 'PAYMENT_IN' | 'PAYMENT_OUT',
  amount: Paise,
): { debit_paise: Paise; credit_paise: Paise } {
  if (amount < 0) throw new Error('Ledger amounts must be positive; use a reversal for corrections');
  switch (event) {
    case 'OPENING':
    case 'DELIVERY_BILL':
    case 'RETAIL_BILL':
    case 'PAYMENT_OUT':
      return { debit_paise: amount, credit_paise: 0 };
    case 'PURCHASE':
    case 'PAYMENT_IN':
      return { debit_paise: 0, credit_paise: amount };
  }
}

/** Reversal of an entry: swaps the sides so the net effect is zero. */
export function reverseSides(e: LedgerEntryLike): { debit_paise: Paise; credit_paise: Paise } {
  return { debit_paise: e.credit_paise, credit_paise: e.debit_paise };
}
