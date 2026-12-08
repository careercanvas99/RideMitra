import {
  corsHeaders,
  createServiceClient,
  getEdgeCashfreeConfig,
  jsonResponse,
  requireEdgeUser,
  sanitizeIndianPhone,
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
    const requestedMethod =
      typeof body?.paymentMethod === 'string' && body.paymentMethod.trim()
        ? body.paymentMethod.trim().toLowerCase()
        : 'cashfree';

    if (!bookingId) {
      return jsonResponse({ error: 'bookingId is required.' }, 400);
    }

    // Fetch authoritative booking + ride + passenger + driver metadata
    const { data: booking, error: bookingErr } = await supabaseAdmin
      .from('bookings')
      .select(
        `
        id,
        ride_id,
        passenger_profile_id,
        booking_status,
        payment_status,
        subtotal_paise,
        total_payable_paise,
        rides!inner (
          id,
          status,
          origin_city,
          destination_city,
          driver_profile_id,
          driver_profiles!inner ( id, profile_id )
        ),
        passenger_profiles!inner (
          id,
          profile_id
        )
      `
      )
      .eq('id', bookingId)
      .maybeSingle();

    if (bookingErr || !booking) {
      return jsonResponse({ error: 'Booking not found.' }, 404);
    }

    const paxProf = Array.isArray(booking.passenger_profiles)
      ? booking.passenger_profiles[0]
      : booking.passenger_profiles;
    const ride = Array.isArray(booking.rides) ? booking.rides[0] : booking.rides;
    const drvProf = ride
      ? Array.isArray(ride.driver_profiles)
        ? ride.driver_profiles[0]
        : ride.driver_profiles
      : null;

    const { data: paxAuthId } = await supabaseAdmin.rpc('resolve_auth_uid_for_profile', {
      p_profile_id: paxProf?.profile_id,
    });
    const { data: drvAuthId } = await supabaseAdmin.rpc('resolve_auth_uid_for_profile', {
      p_profile_id: drvProf?.profile_id,
    });

    if (!paxAuthId || paxAuthId !== user.id) {
      return jsonResponse({ error: 'Only the passenger who made this booking can initiate payment.' }, 403);
    }

    if (!ride || ride.status !== 'completed') {
      return jsonResponse(
        {
          error:
            'Payment becomes available only after the driver marks the trip as completed. Passengers cannot pay before trip completion.',
        },
        400
      );
    }

    if (!['confirmed', 'completed'].includes(booking.booking_status)) {
      return jsonResponse({ error: 'Only confirmed/completed bookings can be paid.' }, 400);
    }

    const { data: existingPayment } = await supabaseAdmin
      .from('ride_payments')
      .select('*')
      .eq('booking_id', bookingId)
      .maybeSingle();

    if (existingPayment?.payment_status === 'successful' || booking.payment_status === 'cashfree_paid') {
      return jsonResponse(
        { error: 'This booking has already been paid successfully.', duplicate: true, payment: existingPayment },
        409
      );
    }

    const amountPaise = Number(booking.total_payable_paise || booking.subtotal_paise || 0);
    const amountInr = Number((amountPaise / 100).toFixed(2));
    if (amountInr <= 0) {
      return jsonResponse({ error: 'Invalid booking payable amount.' }, 400);
    }

    const cfg = await getEdgeCashfreeConfig(supabaseAdmin);
    const orderId = `RM_CF_${Date.now().toString(36).toUpperCase()}_${crypto
      .randomUUID()
      .slice(0, 6)
      .toUpperCase()}`;

    const { data: profileRow } = await supabaseAdmin
      .from('profiles')
      .select('full_name, email, phone')
      .or(`id.eq.${user.id},uid.eq.${user.id}`)
      .maybeSingle();

    const appUrl = (Deno.env.get('APP_URL') || 'https://ridemitra.live').replace(/\/$/, '');
    const returnUrl = `${appUrl}/?cf_order_id=${encodeURIComponent(orderId)}&booking_id=${encodeURIComponent(bookingId)}`;

    const cfHeaders = {
      'x-client-id': cfg.appId,
      'x-client-secret': cfg.secretKey,
      'x-api-version': cfg.apiVersion,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    const orderRes = await fetch(`${cfg.baseUrl}/orders`, {
      method: 'POST',
      headers: cfHeaders,
      body: JSON.stringify({
        order_id: orderId,
        order_amount: amountInr,
        order_currency: 'INR',
        customer_details: {
          customer_id: user.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48),
          customer_name: String(profileRow?.full_name || 'RideMitra Passenger').slice(0, 80),
          customer_email: String(profileRow?.email || user.email || 'support@ridemitra.live').slice(0, 100),
          customer_phone: sanitizeIndianPhone(profileRow?.phone),
        },
        order_meta: { return_url: returnUrl },
        order_note: `RideMitra Post-Trip Payment: ${ride.origin_city} to ${ride.destination_city}`,
      }),
    });

    const orderJson = await orderRes.json().catch(() => ({}));
    if (!orderRes.ok || !orderJson?.payment_session_id) {
      return jsonResponse(
        { error: orderJson?.message || 'Cashfree order creation failed.' },
        502
      );
    }

    let paymentLinkUrl = '';
    try {
      const linkRes = await fetch(`${cfg.baseUrl}/links`, {
        method: 'POST',
        headers: cfHeaders,
        body: JSON.stringify({
          link_id: orderId,
          link_amount: amountInr,
          link_currency: 'INR',
          link_purpose: `RideMitra Fare: ${ride.origin_city} to ${ride.destination_city}`.slice(0, 120),
          customer_details: {
            customer_name: String(profileRow?.full_name || 'RideMitra Passenger').slice(0, 80),
            customer_email: String(profileRow?.email || user.email || 'support@ridemitra.live').slice(0, 100),
            customer_phone: sanitizeIndianPhone(profileRow?.phone),
          },
          link_expiry_time: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
        }),
      });
      const linkJson = await linkRes.json().catch(() => ({}));
      if (linkRes.ok && linkJson?.link_url) {
        paymentLinkUrl = String(linkJson.link_url);
      }
    } catch {
      // Non-fatal fallback
    }

    // Upsert ride_payments row to 'processing'
    const { data: savedPayment, error: saveErr } = await supabaseAdmin
      .from('ride_payments')
      .upsert(
        {
          booking_id: bookingId,
          passenger_id: paxAuthId,
          driver_id: drvAuthId,
          amount: amountInr,
          currency: 'INR',
          payment_method: requestedMethod,
          payment_status: 'processing',
          gateway_name: 'cashfree',
          gateway_order_id: orderId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'booking_id' }
      )
      .select('*')
      .single();

    if (saveErr) {
      return jsonResponse({ error: saveErr.message || 'Could not save payment record.' }, 400);
    }

    return jsonResponse(
      {
        payment: savedPayment,
        orderId,
        cfOrderId: String(orderJson.cf_order_id || ''),
        paymentSessionId: String(orderJson.payment_session_id),
        paymentLinkUrl: paymentLinkUrl || undefined,
        amount: amountInr,
        amountPaise,
        currency: 'INR',
        mode: cfg.environment,
      },
      201
    );
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to create ride payment' },
      500
    );
  }
});
