export interface IndianCity {
  name: string;
  state: string;
  lat: number;
  lng: number;
  popularHub: string;
}

export const INDIAN_CITIES: IndianCity[] = [
  { name: 'Hyderabad', state: 'Telangana', lat: 17.385, lng: 78.4867, popularHub: 'HITEC City / Gachibowli ORR' },
  { name: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, popularHub: 'Silk Board / Hebbal Flyover' },
  { name: 'Vijayawada', state: 'Andhra Pradesh', lat: 16.5062, lng: 80.648, popularHub: 'Benz Circle / PNBS' },
  { name: 'Mumbai', state: 'Maharashtra', lat: 19.076, lng: 72.8777, popularHub: 'Bandra Kurla Complex / Vashi' },
  { name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707, popularHub: 'Guindy / Koyambedu' },
  { name: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567, popularHub: 'Hinjewadi Phase 1 / Wakad' },
  { name: 'Warangal', state: 'Telangana', lat: 17.9689, lng: 79.5941, popularHub: 'Kazipet / Hanamkonda' },
  { name: 'Tirupati', state: 'Andhra Pradesh', lat: 13.6288, lng: 79.4192, popularHub: 'Alipiri / Renigunta Bypass' },
  { name: 'Visakhapatnam', state: 'Andhra Pradesh', lat: 17.6868, lng: 83.2185, popularHub: 'MVP Colony / Maddilapalem' },
  { name: 'Mysuru', state: 'Karnataka', lat: 12.2958, lng: 76.6394, popularHub: 'Infosys Campus / Columbia Asia' },
  { name: 'Nashik', state: 'Maharashtra', lat: 19.9975, lng: 73.7898, popularHub: 'Dwarka Circle / Mumbai Naka' },
  { name: 'Coimbatore', state: 'Tamil Nadu', lat: 11.0168, lng: 76.9558, popularHub: 'Gandhipuram / Neelambur' },
  { name: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lng: 79.0882, popularHub: 'Zero Mile / MIHAN' },
  { name: 'Kurnool', state: 'Andhra Pradesh', lat: 15.8281, lng: 78.0373, popularHub: 'NH-44 Bellary Chowrasta' },
  { name: 'Solapur', state: 'Maharashtra', lat: 17.6599, lng: 75.9064, popularHub: 'NH-65 Pune Bypass' },
];

export const POPULAR_CORRIDORS = [
  {
    from: 'Hyderabad',
    to: 'Bengaluru',
    distanceKm: 575,
    durationHours: '8h 30m',
    typicalPriceInr: 950,
    corridor: 'NH 44 via Kurnool & Anantapur',
  },
  {
    from: 'Hyderabad',
    to: 'Vijayawada',
    distanceKm: 275,
    durationHours: '4h 30m',
    typicalPriceInr: 550,
    corridor: 'NH 65 via Suryapet',
  },
  {
    from: 'Hyderabad',
    to: 'Mumbai',
    distanceKm: 710,
    durationHours: '11h 15m',
    typicalPriceInr: 1250,
    corridor: 'NH 65 & Mumbai-Pune Expressway',
  },
  {
    from: 'Hyderabad',
    to: 'Chennai',
    distanceKm: 625,
    durationHours: '9h 45m',
    typicalPriceInr: 1050,
    corridor: 'NH 65 & NH 16 via Nellore',
  },
  {
    from: 'Hyderabad',
    to: 'Pune',
    distanceKm: 560,
    durationHours: '8h 45m',
    typicalPriceInr: 980,
    corridor: 'NH 65 via Zaheerabad & Solapur',
  },
  {
    from: 'Bengaluru',
    to: 'Chennai',
    distanceKm: 345,
    durationHours: '5h 30m',
    typicalPriceInr: 650,
    corridor: 'NH 48 via Hosur & Vellore',
  },
];

export function findCityCoordinates(cityName: string): IndianCity {
  const lower = (cityName || '').trim().toLowerCase();
  const matched = INDIAN_CITIES.find(
    (c) => lower.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(lower)
  );
  return matched || INDIAN_CITIES[0];
}

export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  // Multiply straight-line by 1.22 Indian highway factor
  return Math.max(15, Math.round(R * c * 1.22));
}
