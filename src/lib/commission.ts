export type CommissionType = 'fixed' | 'percentage';

export interface CommissionRuleInput {
  commissionType: CommissionType;
  fixedAmountPaise: number;
  percentageBps: number; // 1000 = 10.00%
  minCommissionPaise: number;
  maxCommissionPaise: number;
  appliedSource?: 'global_default' | 'ride_override';
  commissionSettingId?: string | null;
}

export interface CommissionCalculationResult {
  commissionableAmountPaise: number;
  adminCommissionPaise: number;
  driverNetPaise: number;
  appliedSource: 'global_default' | 'ride_override';
  commissionType: CommissionType;
  commissionRateSnapshotBps: number;
  commissionFixedSnapshotPaise: number;
  effectivePercent: number;
}

export const DEFAULT_PLATFORM_COMMISSION_RULE: CommissionRuleInput = {
  commissionType: 'percentage',
  fixedAmountPaise: 0,
  percentageBps: 1000, // 10% platform commission, 90% driver earnings
  minCommissionPaise: 0,
  maxCommissionPaise: 0,
  appliedSource: 'global_default',
  commissionSettingId: null,
};

export const DRIVER_RESTRICTION_MESSAGE =
  'Your commission payment is pending for 2 completed rides. Please clear your outstanding balance to receive new ride bookings.';

export const DRIVER_WARNING_MESSAGE =
  'Commission payment is pending for 1 completed ride. Clear your dues soon to avoid ride booking suspension at 2 unpaid rides.';

export const DRIVER_VERIFICATION_MESSAGE =
  'Your Cashfree PG commission settlement is awaiting Admin verification. New ride bookings stay paused until approval.';

/**
 * Pure integer-paise commission calculator.
 * Enforces non-negative payouts and min/max bounds when configured (> 0).
 * Used authoritatively on the server when a ride is marked completed.
 */
export function calculateTripCommission(
  commissionableAmountPaise: number,
  rule: CommissionRuleInput = DEFAULT_PLATFORM_COMMISSION_RULE
): CommissionCalculationResult {
  const safeAmount = Math.max(0, Math.round(commissionableAmountPaise));
  let rawCommission = 0;

  if (rule.commissionType === 'fixed') {
    rawCommission = Math.max(0, Math.round(rule.fixedAmountPaise));
  } else {
    const bps = Math.max(0, Math.min(10000, Math.round(rule.percentageBps)));
    rawCommission = Math.round((safeAmount * bps) / 10000);
    if (rule.minCommissionPaise > 0) {
      rawCommission = Math.max(rawCommission, Math.round(rule.minCommissionPaise));
    }
    if (rule.maxCommissionPaise > 0) {
      rawCommission = Math.min(rawCommission, Math.round(rule.maxCommissionPaise));
    }
  }

  const adminCommissionPaise = Math.max(0, Math.min(safeAmount, rawCommission));
  const driverNetPaise = Math.max(0, safeAmount - adminCommissionPaise);
  const effectivePercent =
    safeAmount > 0 ? Math.round((adminCommissionPaise / safeAmount) * 10000) / 100 : 0;

  return {
    commissionableAmountPaise: safeAmount,
    adminCommissionPaise,
    driverNetPaise,
    appliedSource: rule.appliedSource ?? 'global_default',
    commissionType: rule.commissionType,
    commissionRateSnapshotBps:
      rule.commissionType === 'percentage' ? Math.round(rule.percentageBps) : 0,
    commissionFixedSnapshotPaise:
      rule.commissionType === 'fixed' ? Math.round(rule.fixedAmountPaise) : 0,
    effectivePercent,
  };
}

export function formatINR(paise: number): string {
  const rupees = (paise || 0) / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: rupees % 1 === 0 ? 0 : 2,
  }).format(rupees);
}

/**
 * Returns 23:59:59 IST on the same IST calendar day as `fromDate`.
 * Used for End-of-Day (EOD) driver bank payout settlement guarantees.
 */
export function getEndOfIstDayDate(fromDate: Date = new Date()): Date {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const istShifted = new Date(fromDate.getTime() + istOffsetMs);
  const year = istShifted.getUTCFullYear();
  const month = istShifted.getUTCMonth();
  const day = istShifted.getUTCDate();
  const utcEndMs = Date.UTC(year, month, day, 23, 59, 59, 0) - istOffsetMs;
  return new Date(utcEndMs);
}
