import {
  corsHeaders,
  createServiceClient,
  isEdgeAdmin,
  jsonResponse,
  requireEdgeUser,
} from '../_shared/cashfree.ts';

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }
  if (req.method !== 'GET' && req.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    const supabaseAdmin = createServiceClient();
    const { user, error: authErr } = await requireEdgeUser(req, supabaseAdmin);
    if (!user) {
      return jsonResponse({ error: authErr || 'Unauthorized' }, 401);
    }

    const url = new URL(req.url);
    let bookingId = url.searchParams.get('bookingId') || '';
    let paymentId = url.searchParams.get('paymentId') || '';
    if ((!bookingId && !paymentId) && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      bookingId = typeof body?.bookingId === 'string' ? body.bookingId : '';
      paymentId = typeof body?.paymentId === 'string' ? body.paymentId : '';
    }

    if (!bookingId && !paymentId) {
      return jsonResponse({ error: 'bookingId or paymentId is required.' }, 400);
    }

    let query = supabaseAdmin.from('ride_payments').select('*');
    if (paymentId) query = query.eq('id', paymentId);
    else query = query.eq('booking_id', bookingId);

    const { data: payment } = await query.maybeSingle();
    if (!payment) {
      return jsonResponse({ error: 'Ride payment not found.' }, 404);
    }

    const admin = await isEdgeAdmin(supabaseAdmin, user.id);
    if (payment.passenger_id !== user.id && payment.driver_id !== user.id && !admin) {
      return jsonResponse({ error: 'Forbidden' }, 403);
    }

    const { data: booking } = await supabaseAdmin
      .from('bookings')
      .select('id, ride_id, pickup_stop, dropoff_stop, seats_booked, booking_status, created_at')
      .eq('id', payment.booking_id)
      .maybeSingle();

    const { data: ride } = booking
      ? await supabaseAdmin
          .from('rides')
          .select('id, origin_city, destination_city, origin_address, destination_address, departure_time, status, updated_at')
          .eq('id', booking.ride_id)
          .maybeSingle()
      : { data: null };

    const { data: profilesData } = await supabaseAdmin
      .from('profiles')
      .select('id, uid, full_name, avatar_url, phone')
      .or(`uid.in.(${payment.passenger_id},${payment.driver_id}),id.in.(${payment.passenger_id},${payment.driver_id})`);

    const passengerProfile = (profilesData || []).find(
      (p) => p.uid === payment.passenger_id || p.id === payment.passenger_id
    );
    const driverProfile = (profilesData || []).find(
      (p) => p.uid === payment.driver_id || p.id === payment.driver_id
    );

    return jsonResponse({
      payment,
      booking,
      ride,
      passenger: passengerProfile
        ? { id: payment.passenger_id, fullName: passengerProfile.full_name, avatarUrl: passengerProfile.avatar_url }
        : null,
      driver: driverProfile
        ? { id: payment.driver_id, fullName: driverProfile.full_name, avatarUrl: driverProfile.avatar_url }
        : null,
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to load payment' },
      500
    );
  }
});
