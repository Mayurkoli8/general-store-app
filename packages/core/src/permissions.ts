/** Permission catalogue. Roles are bundles of these; custom roles pick any subset. */
export const PERMISSIONS = [
  'dashboard.owner',
  'products.view',
  'products.manage',
  'prices.view_purchase',
  'stock.view',
  'stock.adjust',
  'purchases.manage',
  'suppliers.manage',
  'retail.sell',
  'retail.bill',
  'retail.reverse',
  'retailers.view',
  'retailers.manage',
  'retailers.view_balance',
  'orders.create',
  'orders.edit',
  'orders.confirm',
  'orders.cancel',
  'orders.view_all',
  'delivery.plan',
  'delivery.execute',
  'delivery.rate_change',
  'payments.collect',
  'payments.view_all',
  'production.manage',
  'reports.basic',
  'reports.financial',
  'team.manage',
  'settings.manage',
  'audit.view',
  'conflicts.resolve',
  'backup.manage',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export type SystemRoleCode = 'OWNER' | 'MANAGER' | 'SALES_REP' | 'DELIVERY';

export const SYSTEM_ROLES: Record<SystemRoleCode, { name: string; permissions: readonly Permission[] }> = {
  OWNER: { name: 'Owner', permissions: PERMISSIONS },
  MANAGER: {
    name: 'Store manager',
    permissions: [
      'products.view',
      'products.manage',
      'stock.view',
      'stock.adjust',
      'purchases.manage',
      'suppliers.manage',
      'retail.sell',
      'retail.bill',
      'retailers.view',
      'retailers.manage',
      'retailers.view_balance',
      'orders.create',
      'orders.edit',
      'orders.confirm',
      'orders.cancel',
      'orders.view_all',
      'delivery.plan',
      'delivery.execute',
      'delivery.rate_change',
      'payments.collect',
      'production.manage',
      'reports.basic',
    ],
  },
  SALES_REP: {
    name: 'Sales representative',
    permissions: [
      'products.view',
      'retailers.view',
      'retailers.view_balance',
      'orders.create',
      'orders.edit',
      'orders.confirm',
      'payments.collect',
    ],
  },
  DELIVERY: {
    name: 'Delivery',
    permissions: ['products.view', 'stock.view', 'retailers.view', 'retailers.view_balance', 'delivery.execute', 'payments.collect'],
  },
};

export interface PermissionHolder {
  rolePermissions: readonly string[];
  extraPermissions?: readonly string[];
  revokedPermissions?: readonly string[];
}

export function effectivePermissions(m: PermissionHolder): Set<string> {
  const set = new Set<string>([...m.rolePermissions, ...(m.extraPermissions ?? [])]);
  for (const p of m.revokedPermissions ?? []) set.delete(p);
  return set;
}

export function can(perms: Set<string> | readonly string[], p: Permission): boolean {
  return perms instanceof Set ? perms.has(p) : perms.includes(p);
}

export function canAny(perms: Set<string> | readonly string[], ps: readonly Permission[]): boolean {
  return ps.some((p) => can(perms, p));
}
