import {
  corsHeaders,
  createServiceClient,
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

    const { data: payments, error: payErr } = await supabaseAdmin
      .from('ride_payments')
      .select('*')
      .eq('driver_id', user.id)
      .order('created_at', { ascending: false });

    if (payErr) {
      return jsonResponse({ error: payErr.message }, 500);
    }

    const bookingIds = (payments || []).map((p) => p.booking_id);
    const passengerIds = Array.from(new Set((payments || []).map((p) => p.passenger_id)));

    const [{ data: bookingsData }, { data: paxProfiles }, { data: notifs }] = await Promise.all([
      bookingIds.length > 0
        ? supabaseAdmin
            .from('bookings')
            .select(
              `
              id, pickup_stop, dropoff_stop, seats_booked, booking_status, created_at,
              rides ( id, origin_city, destination_city, departure_time, status, updated_at )
            `
            )
            .in('id', bookingIds)
        : Promise.resolve({ data: [] }),
      passengerIds.length > 0
        ? supabaseAdmin
            .from('profiles')
            .select('id, uid, full_name, avatar_url, city')
            .or(`uid.in.(${passengerIds.join(',')}),id.in.(${passengerIds.join(',')})`)
        : Promise.resolve({ data: [] }),
      supabaseAdmin
        .from('ride_payment_notifications')
        .select('*')
        .eq('recipient_id', user.id)
        .order('created_at', { ascending: false })
        .limit(30),
    ]);

    const bookingMap = new Map((bookingsData || []).map((b) => [b.id, b]));
    const items = (payments || []).map((p) => {
      const b = bookingMap.get(p.booking_id);
      const r = b ? (Array.isArray(b.rides) ? b.rides[0] : b.rides) : null;
      const pax = (paxProfiles || []).find((pr) => pr.uid === p.passenger_id || pr.id === p.passenger_id);
      return {
        ...p,
        bookingShortId: p.booking_id.slice(0, 8).toUpperCase(),
        passengerName: pax?.full_name || 'Passenger',
        passengerAvatarUrl: pax?.avatar_url || '',
        passengerCity: pax?.city || '',
        pickupStop: b?.pickup_stop || r?.origin_city || '',
        dropoffStop: b?.dropoff_stop || r?.destination_city || '',
        seatsBooked: b?.seats_booked || 1,
        tripOrigin: r?.origin_city || '',
        tripDestination: r?.destination_city || '',
        tripCompletedAt: r?.updated_at || p.created_at,
      };
    });

    const totalReceived = items
      .filter((i) => i.payment_status === 'successful')
      .reduce((sum, i) => sum + Number(i.amount || 0), 0);
    const totalPending = items
      .filter((i) => ['pending', 'processing'].includes(i.payment_status))
      .reduce((sum, i) => sum + Number(i.amount || 0), 0);

    return jsonResponse({
      summary: {
        totalTransactions: items.length,
        successfulCount: items.filter((i) => i.payment_status === 'successful').length,
        pendingCount: items.filter((i) => ['pending', 'processing'].includes(i.payment_status)).length,
        totalReceived,
        totalPending,
      },
      payments: items,
      notifications: notifs || [],
    });
  } catch (err) {
    return jsonResponse(
      { error: err instanceof Error ? err.message : 'Failed to load driver payment history' },
      500
    );
  }
});
