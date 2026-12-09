import { ledgerSides, type PartyType } from '@mm/core';
import type { LocalStore, Writer } from '../store';
import { ValidationError } from '../store';

export type PaymentMode = 'CASH' | 'UPI' | 'BANK' | 'CHEQUE' | 'OTHER';

export interface PaymentInput {
  partyType: PartyType;
  partyId: string;
  direction: 'IN' | 'OUT';
  amountPaise: number;
  mode: PaymentMode;
  referenceNo?: string;
  note?: string;
  tripId?: string | null;
  billId?: string | null;
  purchaseId?: string | null;
}

/** Payments are recorded independently of invoices (PRD rule 12), each with its ledger entry. */
export async function insertPayment(w: Writer, p: PaymentInput): Promise<string> {
  if (!(p.amountPaise > 0)) throw new ValidationError('Amount must be more than zero');
  const number = await w.nextNumber(p.direction === 'IN' ? 'RCP' : 'PAY');
  const paymentId = await w.insert('payments', {
    number,
    party_type: p.partyType,
    party_id: p.partyId,
    direction: p.direction,
    amount_paise: p.amountPaise,
    mode: p.mode,
    reference_no: p.referenceNo ?? null,
    paid_at: w.nowIso(),
    trip_id: p.tripId ?? null,
    bill_id: p.billId ?? null,
    purchase_id: p.purchaseId ?? null,
    note: p.note ?? null,
  });
  await w.insert('ledger_entries', {
    party_type: p.partyType,
    party_id: p.partyId,
    ...ledgerSides(p.direction === 'IN' ? 'PAYMENT_IN' : 'PAYMENT_OUT', p.amountPaise),
    source_type: 'PAYMENT',
    source_id: paymentId,
    occurred_at: w.nowIso(),
    narration: `${p.direction === 'IN' ? 'Payment received' : 'Payment made'} (${p.mode})${p.referenceNo ? ' ' + p.referenceNo : ''}`,
  });
  await w.audit('payment.collect', 'payments', paymentId, { after: { amount: p.amountPaise, mode: p.mode, party: p.partyId } });
  return paymentId;
}

export async function recordPayment(store: LocalStore, p: PaymentInput): Promise<string> {
  return store.write((w) => insertPayment(w, p));
}

/** Retailers who owe money, highest first (PRD "View pending payments"). */
export async function pendingPayments(store: LocalStore) {
  return store.db.all<{ id: string; shop_name: string; area_name: string | null; phone: string | null; balance_paise: number; last_payment_at: string | null }>(
    `SELECT r.id, r.shop_name, a.name AS area_name, r.phone,
            SUM(le.debit_paise - le.credit_paise) AS balance_paise,
            (SELECT MAX(paid_at) FROM payments p WHERE p.party_type = 'RETAILER' AND p.party_id = r.id) AS last_payment_at
       FROM retailers r JOIN ledger_entries le ON le.party_type = 'RETAILER' AND le.party_id = r.id
       LEFT JOIN areas a ON a.id = r.area_id
      GROUP BY r.id, r.shop_name, a.name, r.phone
     HAVING balance_paise > 0
      ORDER BY balance_paise DESC`,
  );
}

/** Cash collection summary (PRD §14.5) by employee and mode, optionally for one trip. */
export async function cashCollection(store: LocalStore, f: { fromIso: string; toIso: string; tripId?: string }) {
  const params: string[] = [f.fromIso, f.toIso];
  let tripFilter = '';
  if (f.tripId) {
    tripFilter = 'AND p.trip_id = ?';
    params.push(f.tripId);
  }
  return store.db.all<{ user_id: string; name: string | null; mode: string; total_paise: number; count: number }>(
    `SELECT p.created_by AS user_id, m.display_name AS name, p.mode, SUM(p.amount_paise) AS total_paise, COUNT(*) AS count
       FROM payments p LEFT JOIN business_memberships m ON m.user_id = p.created_by
      WHERE p.direction = 'IN' AND p.paid_at >= ? AND p.paid_at < ? ${tripFilter}
      GROUP BY p.created_by, m.display_name, p.mode ORDER BY name, p.mode`,
    params,
  );
}
