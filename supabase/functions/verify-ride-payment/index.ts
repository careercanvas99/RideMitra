import {
  corsHeaders,
  createServiceClient,
  getEdgeCashfreeConfig,
  isEdgeAdmin,
  jsonResponse,
  requireEdgeUser,
  verifyCashfreeOrderServerSide,
} from '../_shared/cashfree.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseAdmin = createServiceClient();
    const { user, error: authErr } = await requireEdgeUser(req, supabaseAdmin);
    if (!user) {
      return jsonResponse({ error: authErr || 'Unauthorized' }, 401);
    }

    const body = await req.json().catch(() => ({}));
    const bookingId = typeof body?.bookingId === 'string' ? body.bookingId.trim() : '';
    const paymentId = typeof body?.paymentId === 'string' ? body.paymentId.trim() : '';
    const orderIdInput = typeof body?.orderId === 'string' ? body.orderId.trim() : '';

    if (!bookingId && !paymentId && !orderIdInput) {
      return jsonResponse({ error: 'bookingId, paymentId, or orderId is required.' }, 400);
    }

    let query = supabaseAdmin.from('ride_payments').select('*');
    if (paymentId) query = query.eq('id', paymentId);
    else if (bookingId) query = query.eq('booking_id', bookingId);
    else query = query.eq('gateway_order_id', orderIdInput);

    const { data: ridePayment, error: rpErr } = await query.maybeSingle();
    if (rpErr || !ridePayment) {
      return jsonResponse({ error: 'Ride payment record not found.' }, 404);
    }

    const admin = await isEdgeAdmin(supabaseAdmin, user.id);
    if (ridePayment.passenger_id !== user.id && !admin) {
      return jsonResponse({ error: 'Only the paying passenger or an admin can verify this payment.' }, 403);
    }

    // Idempotent return if already verified successful
    if (ridePayment.payment_status === 'successful') {
      return jsonResponse({
        verified: true,
        alreadyVerified: true,
        payment: ridePayment,
      });
    }

    const orderId = orderIdInput || ridePayment.gateway_order_id;
    if (!orderId) {
      return jsonResponse({ error: 'No Cashfree order ID associated with this payment yet.' }, 400);
    }

    const cfg = await getEdgeCashfreeConfig(supabaseAdmin);
    const verifyRes = await verifyCashfreeOrderServerSide(cfg, orderId, Number(ridePayment.amount));

    if (!verifyRes.verified) {
      if (verifyRes.failed) {
        await supabaseAdmin
          .from('ride_payments')
          .update({ payment_status: 'failed', updated_at: new Date().toISOString() })
          .eq('id', ridePayment.id)
          .neq('payment_status', 'successful');
      }
      return jsonResponse(
        {
          verified: false,
          status: verifyRes.status,
          error: verifyRes.message,
          payment: ridePayment,
        },
        402
      );
    }

    // Backend confirmed payment -> transition ride_payments to 'successful'
    const nowIso = new Date().toISOString();
    const { data: updatedPayment, error: updErr } = await supabaseAdmin
      .from('ride_payments')
      .update({
        payment_status: 'successful',
        payment_method: verifyRes.paymentMode.toLowerCase(),
        gateway_order_id: orderId,
        gateway_payment_id: verifyRes.gatewayPaymentId,
        gateway_transaction_id: verifyRes.gatewayTransactionId,
        paid_at: nowIso,
        updated_at: nowIso,
      })
      .eq('id', ridePayment.id)
      .neq('payment_status', 'successful')
      .select('*')
      .maybeSingle();

    if (updErr) {
      return jsonResponse({ error: updErr.message || 'Failed to finalize payment.' }, 400);
    }

    // Keep legacy bookings & payments tables synced
    await supabaseAdmin
      .from('bookings')
      .update({
        payment_method: 'cashfree',
        payment_status: 'cashfree_paid',
        updated_at: nowIso,
      })
      .eq('id', ridePayment.booking_id);

    await supabaseAdmin
      .from('payments')
      .update({
        status: 'cashfree_paid',
        utr_reference: verifyRes.gatewayTransactionId,
        verified_server_side: true,
        updated_at: nowIso,
      })
      .eq('booking_id', ridePayment.booking_id);

    const finalPayment = updatedPayment || ridePayment;
    return jsonResponse({
      verified: true,
      payment: finalPayment,
      gatewayDetails: verifyRes,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Verification failed' },
      500
    );
  }
});
