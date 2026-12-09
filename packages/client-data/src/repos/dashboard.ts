import type { LocalStore } from '../store';
import { listStock } from './catalog';

export interface Dashboard {
  totalProducts: number;
  lowStock: number;
  outOfStock: number;
  negativeStock: number;
  retailSalesTodayPaise: number;
  retailStockOutsToday: number;
  wholesaleDeliveredTodayPaise: number;
  cashCollectedTodayPaise: number;
  ordersToPrepare: number;
  ordersReady: number;
  ordersOnTrip: number;
  tripsInProgress: number;
  outstandingPaise: number;
  retailersWithBalance: number;
  myOrdersToday: number;
  myOrdersTodayPaise: number;
  conflicts: number;
}

/** Everything on the home screen, from local data only (PRD §5). `dayStartIso` = local midnight. */
export async function getDashboard(store: LocalStore, dayStartIso: string): Promise<Dashboard> {
  const db = store.db;
  const n = async (sql: string, params: string[] = []) => (await db.get<{ n: number }>(sql, params))?.n ?? 0;
  const stock = await listStock(store).catch(() => []);
  const balances = await db.all<{ b: number }>(
    `SELECT SUM(debit_paise - credit_paise) AS b FROM ledger_entries WHERE party_type = 'RETAILER' GROUP BY party_id HAVING b > 0`,
  );
  return {
    totalProducts: stock.length,
    lowStock: stock.filter((s) => s.level === 'LOW').length,
    outOfStock: stock.filter((s) => s.level === 'OUT').length,
    negativeStock: stock.filter((s) => s.level === 'NEGATIVE').length,
    retailSalesTodayPaise: await n(`SELECT COALESCE(SUM(total_paise), 0) AS n FROM retail_sales WHERE sold_at >= ?`, [dayStartIso]),
    retailStockOutsToday: await n(`SELECT COUNT(*) AS n FROM retail_sales WHERE sold_at >= ? AND reverses_id IS NULL`, [dayStartIso]),
    wholesaleDeliveredTodayPaise: await n(`SELECT COALESCE(SUM(delivered_total_paise), 0) AS n FROM delivery_bills WHERE finalized_at >= ?`, [dayStartIso]),
    cashCollectedTodayPaise: await n(`SELECT COALESCE(SUM(amount_paise), 0) AS n FROM payments WHERE direction = 'IN' AND paid_at >= ?`, [dayStartIso]),
    ordersToPrepare: await n(`SELECT COUNT(*) AS n FROM sales_orders WHERE status IN ('CONFIRMED','PENDING_PREPARATION')`),
    ordersReady: await n(`SELECT COUNT(*) AS n FROM sales_orders WHERE status = 'READY_FOR_DELIVERY'`),
    ordersOnTrip: await n(`SELECT COUNT(*) AS n FROM sales_orders WHERE status = 'ASSIGNED_TO_DELIVERY'`),
    tripsInProgress: await n(`SELECT COUNT(*) AS n FROM delivery_trips WHERE status IN ('LOADED','IN_PROGRESS')`),
    outstandingPaise: balances.reduce((a, r) => a + r.b, 0),
    retailersWithBalance: balances.length,
    myOrdersToday: await n(`SELECT COUNT(*) AS n FROM sales_orders WHERE rep_user_id = ? AND order_date >= ?`, [store.session.userId, dayStartIso]),
    myOrdersTodayPaise: await n(`SELECT COALESCE(SUM(total_paise), 0) AS n FROM sales_orders WHERE rep_user_id = ? AND order_date >= ?`, [
      store.session.userId,
      dayStartIso,
    ]),
    conflicts: await n(`SELECT COUNT(*) AS n FROM sync_conflicts WHERE status = 'OPEN'`),
  };
}

/** Simple sales report rows by day (PRD §16.2), retail and wholesale kept separate. */
export async function salesByDay(store: LocalStore, fromIso: string, toIso: string) {
  return store.db.all<{ day: string; retail_paise: number; retail_count: number; wholesale_paise: number; collected_paise: number }>(
    `WITH days AS (
       SELECT substr(sold_at, 1, 10) AS day, SUM(total_paise) AS retail_paise, COUNT(*) AS retail_count, 0 AS wholesale_paise, 0 AS collected_paise
         FROM retail_sales WHERE sold_at >= ? AND sold_at < ? GROUP BY day
       UNION ALL
       SELECT substr(finalized_at, 1, 10), 0, 0, SUM(delivered_total_paise), 0 FROM delivery_bills
        WHERE finalized_at >= ? AND finalized_at < ? GROUP BY 1
       UNION ALL
       SELECT substr(paid_at, 1, 10), 0, 0, 0, SUM(amount_paise) FROM payments
        WHERE direction = 'IN' AND paid_at >= ? AND paid_at < ? GROUP BY 1)
     SELECT day, SUM(retail_paise) AS retail_paise, SUM(retail_count) AS retail_count, SUM(wholesale_paise) AS wholesale_paise, SUM(collected_paise) AS collected_paise
       FROM days GROUP BY day ORDER BY day DESC`,
    [fromIso, toIso, fromIso, toIso, fromIso, toIso],
  );
}

/** Product-wise quantities sold (retail) and delivered (wholesale) in a period. */
export async function productSales(store: LocalStore, fromIso: string, toIso: string) {
  return store.db.all<{ variant_id: string; product_name: string; variant_name: string; base_unit: string; retail_qty: number; wholesale_qty: number }>(
    `SELECT v.id AS variant_id, p.name AS product_name, v.name AS variant_name, v.base_unit,
            -COALESCE(SUM(CASE WHEN m.type = 'RETAIL_SALE' THEN m.qty_delta_base END), 0) AS retail_qty,
            -COALESCE(SUM(CASE WHEN m.type = 'WHOLESALE_DELIVERY' THEN m.qty_delta_base END), 0) AS wholesale_qty
       FROM stock_movements m JOIN product_variants v ON v.id = m.variant_id JOIN products p ON p.id = v.product_id
      WHERE m.occurred_at >= ? AND m.occurred_at < ? AND m.type IN ('RETAIL_SALE', 'WHOLESALE_DELIVERY')
      GROUP BY v.id, p.name, v.name, v.base_unit ORDER BY (retail_qty + wholesale_qty) DESC`,
    [fromIso, toIso],
  );
}
