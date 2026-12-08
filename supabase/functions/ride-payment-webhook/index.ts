import {
  corsHeaders,
  createServiceClient,
  getEdgeCashfreeConfig,
  jsonResponse,
  verifyCashfreeWebhookHmac,
} from '../_shared/cashfree.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  const supabaseAdmin = createServiceClient();
  try {
    const rawBody = await req.text();
    const timestamp = req.headers.get('x-webhook-timestamp') || '';
    const signature = req.headers.get('x-webhook-signature') || '';
    const cfg = await getEdgeCashfreeConfig(supabaseAdmin);

    const validSig = await verifyCashfreeWebhookHmac({
      rawBody,
      timestamp,
      signature,
      secretKey: cfg.secretKey,
    });

    if (!validSig) {
      return jsonResponse({ error: 'Invalid webhook signature' }, 401);
    }

    const event = JSON.parse(rawBody || '{}');
    const eventType = String(event?.type || 'PAYMENT_WEBHOOK');
    const orderId = String(event?.data?.order?.order_id || '').trim();
    const cfPaymentId = String(event?.data?.payment?.cf_payment_id || '').trim();
    const bankRef = String(event?.data?.payment?.bank_reference || '').trim();
    const paymentStatus = String(event?.data?.payment?.payment_status || '').toUpperCase();
    const paymentGroup = String(event?.data?.payment?.payment_group || 'cashfree').toLowerCase();
    const paidAmount = Number(event?.data?.payment?.payment_amount || event?.data?.order?.order_amount || 0);

    const gatewayEventId = String(
      event?.event_id ||
        `${eventType}:${orderId || 'no_order'}:${cfPaymentId || 'no_pay'}:${paymentStatus || 'unknown'}`
    );

    // Idempotent deduplication check
    const { data: existingEvt } = await supabaseAdmin
      .from('ride_payment_webhook_events')
      .select('id, processing_status')
      .eq('gateway_event_id', gatewayEventId)
      .maybeSingle();

    if (existingEvt && existingEvt.processing_status === 'processed') {
      return jsonResponse({ ok: true, duplicate: true, eventId: gatewayEventId });
    }

    const { data: webhookRow } = await supabaseAdmin
      .from('ride_payment_webhook_events')
      .upsert(
        {
          gateway_name: 'cashfree',
          gateway_event_id: gatewayEventId,
          gateway_payment_id: cfPaymentId || null,
          event_type: eventType,
          processing_status: 'received',
          payload: event,
        },
        { onConflict: 'gateway_event_id' }
      )
      .select('id')
      .single();

    if (!orderId) {
      if (webhookRow?.id) {
        await supabaseAdmin
          .from('ride_payment_webhook_events')
          .update({ processing_status: 'ignored', processed_at: new Date().toISOString() })
          .eq('id', webhookRow.id);
      }
      return jsonResponse({ ok: true, ignored: true });
    }

    const { data: ridePayment } = await supabaseAdmin
      .from('ride_payments')
      .select('*')
      .eq('gateway_order_id', orderId)
      .maybeSingle();

    if (!ridePayment) {
      if (webhookRow?.id) {
        await supabaseAdmin
          .from('ride_payment_webhook_events')
          .update({ processing_status: 'ignored', processed_at: new Date().toISOString() })
          .eq('id', webhookRow.id);
      }
      return jsonResponse({ ok: true, ignored: true });
    }

    const nowIso = new Date().toISOString();

    if (paymentStatus === 'SUCCESS') {
      if (paidAmount > 0 && paidAmount + 0.01 < Number(ridePayment.amount)) {
        await supabaseAdmin
          .from('ride_payment_webhook_events')
          .update({ processing_status: 'failed', processed_at: nowIso })
          .eq('id', webhookRow?.id);
        return jsonResponse({ error: 'Amount mismatch in webhook payload' }, 400);
      }

      if (ridePayment.payment_status !== 'successful') {
        await supabaseAdmin
          .from('ride_payments')
          .update({
            payment_status: 'successful',
            payment_method: paymentGroup,
            gateway_payment_id: cfPaymentId || orderId,
            gateway_transaction_id: bankRef || cfPaymentId || orderId,
            paid_at: event?.data?.payment?.payment_time || nowIso,
            updated_at: nowIso,
          })
          .eq('id', ridePayment.id)
          .neq('payment_status', 'successful');

        await supabaseAdmin
          .from('bookings')
          .update({ payment_method: 'cashfree', payment_status: 'cashfree_paid', updated_at: nowIso })
          .eq('id', ridePayment.booking_id);

        await supabaseAdmin
          .from('payments')
          .update({
            status: 'cashfree_paid',
            utr_reference: bankRef || cfPaymentId,
            verified_server_side: true,
            updated_at: nowIso,
          })
          .eq('booking_id', ridePayment.booking_id);
      }
    } else if (['FAILED', 'USER_DROPPED', 'CANCELLED'].includes(paymentStatus)) {
      if (ridePayment.payment_status !== 'successful') {
        await supabaseAdmin
          .from('ride_payments')
          .update({ payment_status: 'failed', updated_at: nowIso })
          .eq('id', ridePayment.id);
      }
    } else if (eventType.includes('REFUND') && paymentStatus === 'SUCCESS') {
      await supabaseAdmin
        .from('ride_payments')
        .update({ payment_status: 'refunded', updated_at: nowIso })
        .eq('id', ridePayment.id);
    }

    if (webhookRow?.id) {
      await supabaseAdmin
        .from('ride_payment_webhook_events')
        .update({ processing_status: 'processed', processed_at: nowIso })
        .eq('id', webhookRow.id);
    }

    return jsonResponse({ ok: true, eventId: gatewayEventId });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Webhook processing failed' },
      500
    );
  }
});
