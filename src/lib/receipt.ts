export interface RidePaymentReceiptData {
  receiptNumber?: string | null;
  bookingId?: string;
  routeLabel: string;
  pickupStop?: string;
  dropoffStop?: string;
  passengerName: string;
  driverName?: string;
  vehicleDetails?: string;
  amountInr: number;
  paymentMethod?: string;
  gatewayDisplayName?: string;
  paymentStatus: string;
  gatewayOrderId?: string | null;
  gatewayTransactionId?: string | null;
  gatewayPaymentId?: string | null;
  paidAt?: string | null;
  tripCompletedAt?: string | null;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatReceiptDate(value?: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function downloadRidePaymentReceipt(data: RidePaymentReceiptData): void {
  const shortBookingId = data.bookingId
    ? `#${data.bookingId.slice(0, 8).toUpperCase()}`
    : '—';
  const receiptNo = data.receiptNumber || `RM-${data.bookingId?.slice(0, 8).toUpperCase() || 'RECEIPT'}`;
  const txnId = data.gatewayTransactionId || data.gatewayPaymentId || data.gatewayOrderId || '—';
  const formattedAmount = new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(data.amountInr || 0));
  const gwName = data.gatewayDisplayName || 'Online Payment';
  const rawMethod = (data.paymentMethod || gwName).trim();
  const displayMethod = /^cashfree/i.test(rawMethod) ? gwName : rawMethod;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>RideMitra Payment Receipt - ${escapeHtml(receiptNo)}</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f8fafc; color: #172033; margin: 0; padding: 32px 16px; }
    .card { max-width: 640px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; }
    .header { background: #14213D; color: #ffffff; padding: 24px 28px; display: flex; justify-content: space-between; align-items: center; }
    .brand { font-size: 20px; font-weight: 800; letter-spacing: -0.02em; }
    .badge { background: #20A66A; color: #ffffff; font-size: 11px; font-weight: 700; padding: 6px 12px; border-radius: 8px; text-transform: uppercase; letter-spacing: 0.04em; }
    .hero { background: #f0fdf4; border-bottom: 1px solid #dcfce7; padding: 20px 28px; display: flex; justify-content: space-between; align-items: center; }
    .amount { font-size: 28px; font-weight: 800; color: #0B7A53; font-family: ui-monospace, monospace; }
    .meta-label { font-size: 11px; color: #64748b; text-transform: uppercase; letter-spacing: 0.05em; font-weight: 600; }
    .rows { padding: 12px 28px 24px; }
    .row { display: flex; justify-content: space-between; gap: 16px; padding: 11px 0; border-bottom: 1px solid #f1f5f9; font-size: 13px; }
    .row:last-child { border-bottom: none; }
    .label { color: #64748b; }
    .val { font-weight: 600; color: #14213D; text-align: right; word-break: break-word; }
    .mono { font-family: ui-monospace, monospace; }
    .footer { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 28px; font-size: 11px; color: #64748b; display: flex; justify-content: space-between; }
    @media print { body { background: #ffffff; padding: 0; } .card { border: 1px solid #cbd5e1; } }
  </style>
</head>
<body>
  <div class="card">
    <div class="header">
      <div>
        <div class="brand">RideMitra</div>
        <div style="font-size:12px;color:#cbd5e1;margin-top:2px;">Official Post-Trip Payment Receipt</div>
      </div>
      <div class="badge">${escapeHtml(data.paymentStatus === 'successful' || data.paymentStatus === 'cashfree_paid' ? 'PAYMENT SUCCESSFUL' : data.paymentStatus)}</div>
    </div>
    <div class="hero">
      <div>
        <div class="meta-label">Amount Paid</div>
        <div class="amount">${escapeHtml(formattedAmount)}</div>
      </div>
      <div style="text-align:right;">
        <div class="meta-label">Receipt Number</div>
        <div class="val mono" style="font-size:14px;">${escapeHtml(receiptNo)}</div>
      </div>
    </div>
    <div class="rows">
      <div class="row"><span class="label">Booking ID</span><span class="val mono">${escapeHtml(shortBookingId)}</span></div>
      <div class="row"><span class="label">Passenger Name</span><span class="val">${escapeHtml(data.passengerName)}</span></div>
      ${data.driverName ? `<div class="row"><span class="label">Driver Name</span><span class="val">${escapeHtml(data.driverName)}</span></div>` : ''}
      ${data.vehicleDetails ? `<div class="row"><span class="label">Vehicle Details</span><span class="val">${escapeHtml(data.vehicleDetails)}</span></div>` : ''}
      <div class="row"><span class="label">Route</span><span class="val">${escapeHtml(data.routeLabel)}</span></div>
      ${data.pickupStop ? `<div class="row"><span class="label">Pickup Location</span><span class="val">${escapeHtml(data.pickupStop)}</span></div>` : ''}
      ${data.dropoffStop ? `<div class="row"><span class="label">Drop Location</span><span class="val">${escapeHtml(data.dropoffStop)}</span></div>` : ''}
      ${data.tripCompletedAt ? `<div class="row"><span class="label">Trip Completed At</span><span class="val">${escapeHtml(formatReceiptDate(data.tripCompletedAt))}</span></div>` : ''}
      <div class="row"><span class="label">Payment Method</span><span class="val">${escapeHtml(displayMethod.toUpperCase())}</span></div>
      <div class="row"><span class="label">Transaction ID</span><span class="val mono">${escapeHtml(txnId)}</span></div>
      ${data.gatewayOrderId ? `<div class="row"><span class="label">Order Reference ID</span><span class="val mono">${escapeHtml(data.gatewayOrderId)}</span></div>` : ''}
      <div class="row"><span class="label">Payment Date &amp; Time</span><span class="val">${escapeHtml(formatReceiptDate(data.paidAt))}</span></div>
    </div>
    <div class="footer">
      <span>Verified via ${escapeHtml(gwName)}</span>
      <span>RideMitra.live</span>
    </div>
  </div>
</body>
</html>`;

  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `RideMitra-Receipt-${receiptNo.replace(/[^A-Za-z0-9_-]/g, '')}.html`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
