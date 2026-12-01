export interface IndianCity {
  name: string;
  state: string;
  lat: number;
  lng: number;
  popularHub: string;
}

export const INDIAN_CITIES: IndianCity[] = [
  { name: 'Delhi', state: 'Delhi NCR', lat: 28.6139, lng: 77.209, popularHub: 'Connaught Place / Kashmere Gate' },
  { name: 'Gurugram', state: 'Haryana', lat: 28.4595, lng: 77.0266, popularHub: 'CyberHub / IFFCO Chowk' },
  { name: 'Noida', state: 'Uttar Pradesh', lat: 28.5355, lng: 77.391, popularHub: 'Sector 18 / Pari Chowk' },
  { name: 'Mumbai', state: 'Maharashtra', lat: 19.076, lng: 72.8777, popularHub: 'Bandra Kurla Complex / Vashi' },
  { name: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, popularHub: 'Silk Board / Hebbal Flyover' },
  { name: 'Hyderabad', state: 'Telangana', lat: 17.385, lng: 78.4867, popularHub: 'HITEC City / Gachibowli ORR' },
  { name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707, popularHub: 'Guindy / Koyambedu' },
  { name: 'Kolkata', state: 'West Bengal', lat: 22.5726, lng: 88.3639, popularHub: 'Salt Lake / Esplanade' },
  { name: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567, popularHub: 'Hinjewadi Phase 1 / Wakad' },
  { name: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lng: 72.5714, popularHub: 'SG Highway / Kalupur' },
  { name: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.7873, popularHub: 'Sindhi Camp / MI Road' },
  { name: 'Surat', state: 'Gujarat', lat: 21.1702, lng: 72.8311, popularHub: 'Adajan / Ring Road' },
  { name: 'Lucknow', state: 'Uttar Pradesh', lat: 26.8467, lng: 80.9462, popularHub: 'Gomti Nagar / Charbagh' },
  { name: 'Chandigarh', state: 'Chandigarh', lat: 30.7333, lng: 76.7794, popularHub: 'Sector 17 / Tribune Chowk' },
  { name: 'Kochi', state: 'Kerala', lat: 9.9312, lng: 76.2673, popularHub: 'Edappally / Vyttila Hub' },
  { name: 'Indore', state: 'Madhya Pradesh', lat: 22.7196, lng: 75.8577, popularHub: 'Vijay Nagar / Bhawarkua' },
  { name: 'Bhopal', state: 'Madhya Pradesh', lat: 23.2599, lng: 77.4126, popularHub: 'MP Nagar / Habibganj' },
  { name: 'Bhubaneswar', state: 'Odisha', lat: 20.2961, lng: 85.8245, popularHub: 'Jayadev Vihar / Master Canteen' },
  { name: 'Patna', state: 'Bihar', lat: 25.5941, lng: 85.1376, popularHub: 'Boring Road / Gandhi Maidan' },
  { name: 'Guwahati', state: 'Assam', lat: 26.1445, lng: 91.7362, popularHub: 'GS Road / Khanapara' },
  { name: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lng: 79.0882, popularHub: 'Zero Mile / MIHAN' },
  { name: 'Visakhapatnam', state: 'Andhra Pradesh', lat: 17.6868, lng: 83.2185, popularHub: 'MVP Colony / Maddilapalem' },
  { name: 'Vijayawada', state: 'Andhra Pradesh', lat: 16.5062, lng: 80.648, popularHub: 'Benz Circle / PNBS' },
  { name: 'Coimbatore', state: 'Tamil Nadu', lat: 11.0168, lng: 76.9558, popularHub: 'Gandhipuram / Neelambur' },
  { name: 'Thiruvananthapuram', state: 'Kerala', lat: 8.5241, lng: 76.9366, popularHub: 'Technopark / Thampanoor' },
  { name: 'Vadodara', state: 'Gujarat', lat: 22.3072, lng: 73.1812, popularHub: 'Alkapuri / Express Highway' },
  { name: 'Kanpur', state: 'Uttar Pradesh', lat: 26.4499, lng: 80.3319, popularHub: 'Civil Lines / Mall Road' },
  { name: 'Agra', state: 'Uttar Pradesh', lat: 27.1767, lng: 78.0081, popularHub: 'Yamuna Expressway / Taj East' },
  { name: 'Varanasi', state: 'Uttar Pradesh', lat: 25.3176, lng: 82.9739, popularHub: 'Cantt / Lanka' },
  { name: 'Dehradun', state: 'Uttarakhand', lat: 30.3165, lng: 78.0322, popularHub: 'ISBT / Rajpur Road' },
  { name: 'Amritsar', state: 'Punjab', lat: 31.634, lng: 74.8723, popularHub: 'Golden Temple Corridor / Bypass' },
  { name: 'Ludhiana', state: 'Punjab', lat: 30.901, lng: 75.8573, popularHub: 'Ferozepur Road / Samrala Chowk' },
  { name: 'Ranchi', state: 'Jharkhand', lat: 23.3441, lng: 85.3096, popularHub: 'Lalpur / Kantatoli' },
  { name: 'Raipur', state: 'Chhattisgarh', lat: 21.2514, lng: 81.6296, popularHub: 'Telibandha / Tatibandh' },
  { name: 'Goa', state: 'Goa', lat: 15.4909, lng: 73.8278, popularHub: 'Panaji / Madgaon' },
  { name: 'Udaipur', state: 'Rajasthan', lat: 24.5854, lng: 73.7125, popularHub: 'Fatehpura / NH-48 Bypass' },
  { name: 'Mysuru', state: 'Karnataka', lat: 12.2958, lng: 76.6394, popularHub: 'Infosys Campus / Ring Road' },
  { name: 'Mangaluru', state: 'Karnataka', lat: 12.9141, lng: 74.856, popularHub: 'Pumpwell / Lalbagh' },
  { name: 'Madurai', state: 'Tamil Nadu', lat: 9.9252, lng: 78.1198, popularHub: 'Mattuthavani / Bypass' },
  { name: 'Tirupati', state: 'Andhra Pradesh', lat: 13.6288, lng: 79.4192, popularHub: 'Alipiri / Renigunta Bypass' },
  { name: 'Warangal', state: 'Telangana', lat: 17.9689, lng: 79.5941, popularHub: 'Kazipet / Hanamkonda' },
  { name: 'Nashik', state: 'Maharashtra', lat: 19.9975, lng: 73.7898, popularHub: 'Dwarka Circle / Mumbai Naka' },
  { name: 'Kurnool', state: 'Andhra Pradesh', lat: 15.8281, lng: 78.0373, popularHub: 'NH-44 Bellary Chowrasta' },
  { name: 'Solapur', state: 'Maharashtra', lat: 17.6599, lng: 75.9064, popularHub: 'NH-65 Pune Bypass' },
  { name: 'Srinagar', state: 'Jammu & Kashmir', lat: 34.0837, lng: 74.7973, popularHub: 'Lal Chowk / Pantha Chowk' },
];

export const POPULAR_CORRIDORS = [
  {
    from: 'Delhi',
    to: 'Jaipur',
    distanceKm: 280,
    durationHours: '4h 45m',
    typicalPriceInr: 620,
    corridor: 'Delhi–Mumbai Expressway & NH 48',
  },
  {
    from: 'Mumbai',
    to: 'Pune',
    distanceKm: 150,
    durationHours: '3h 10m',
    typicalPriceInr: 420,
    corridor: 'Mumbai–Pune Expressway via Lonavala',
  },
  {
    from: 'Hyderabad',
    to: 'Bengaluru',
    distanceKm: 575,
    durationHours: '8h 30m',
    typicalPriceInr: 950,
    corridor: 'NH 44 via Kurnool & Anantapur',
  },
  {
    from: 'Bengaluru',
    to: 'Chennai',
    distanceKm: 345,
    durationHours: '5h 30m',
    typicalPriceInr: 650,
    corridor: 'NH 48 via Hosur & Vellore',
  },
  {
    from: 'Ahmedabad',
    to: 'Surat',
    distanceKm: 265,
    durationHours: '4h 30m',
    typicalPriceInr: 580,
    corridor: 'NH 48 via Vadodara & Bharuch',
  },
  {
    from: 'Kolkata',
    to: 'Bhubaneswar',
    distanceKm: 440,
    durationHours: '7h 15m',
    typicalPriceInr: 820,
    corridor: 'NH 16 via Kharagpur & Balasore',
  },
];

export function findCityCoordinates(cityName: string): IndianCity {
  const lower = (cityName || '').trim().toLowerCase();
  if (!lower) return INDIAN_CITIES[0];
  const exact = INDIAN_CITIES.find((c) => c.name.toLowerCase() === lower);
  if (exact) return exact;
  const matched = INDIAN_CITIES.find(
    (c) => lower.includes(c.name.toLowerCase()) || c.name.toLowerCase().includes(lower)
  );
  return matched || INDIAN_CITIES[0];
}

export function matchCityCoordinates(cityName: string): IndianCity | null {
  const lower = (cityName || '').trim().toLowerCase();
  if (lower.length < 2) return null;
  const exact = INDIAN_CITIES.find((c) => c.name.toLowerCase() === lower);
  if (exact) return exact;
  return (
    INDIAN_CITIES.find(
      (c) => c.name.toLowerCase().startsWith(lower) || lower.includes(c.name.toLowerCase())
    ) || null
  );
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
