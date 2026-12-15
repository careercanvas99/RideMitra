export interface IndianCity {
  name: string;
  state: string;
  lat: number;
  lng: number;
  popularHub: string;
  aliases?: string[];
}

export const INDIAN_CITIES: IndianCity[] = [
  // 1st Priority Hub: Hyderabad & Metro Corridors
  { name: 'Hyderabad', state: 'Telangana', lat: 17.385, lng: 78.4867, popularHub: 'HITEC City / Gachibowli ORR', aliases: ['Hyd', 'Cyberabad'] },
  // Metro & Tier-1 Cities
  { name: 'Bengaluru', state: 'Karnataka', lat: 12.9716, lng: 77.5946, popularHub: 'Silk Board / Hebbal Flyover', aliases: ['Bangalore', 'BLR'] },
  { name: 'Mumbai', state: 'Maharashtra', lat: 19.076, lng: 72.8777, popularHub: 'Bandra Kurla Complex / Vashi', aliases: ['Bombay'] },
  { name: 'Pune', state: 'Maharashtra', lat: 18.5204, lng: 73.8567, popularHub: 'Hinjewadi Phase 1 / Wakad' },
  { name: 'Chennai', state: 'Tamil Nadu', lat: 13.0827, lng: 80.2707, popularHub: 'Guindy / Koyambedu', aliases: ['Madras'] },
  { name: 'Delhi', state: 'Delhi NCR', lat: 28.6139, lng: 77.209, popularHub: 'Connaught Place / Kashmere Gate', aliases: ['New Delhi', 'NCR'] },
  { name: 'Gurugram', state: 'Haryana', lat: 28.4595, lng: 77.0266, popularHub: 'CyberHub / IFFCO Chowk', aliases: ['Gurgaon'] },
  { name: 'Noida', state: 'Uttar Pradesh', lat: 28.5355, lng: 77.391, popularHub: 'Sector 18 / Pari Chowk', aliases: ['Greater Noida'] },
  { name: 'Faridabad', state: 'Haryana', lat: 28.4089, lng: 77.3178, popularHub: 'Bata Chowk / Badarpur Border' },
  { name: 'Ghaziabad', state: 'Uttar Pradesh', lat: 28.6692, lng: 77.4538, popularHub: 'Kaushambi / Indirapuram' },
  { name: 'Navi Mumbai', state: 'Maharashtra', lat: 19.033, lng: 73.0297, popularHub: 'Vashi / Panvel Expressway' },
  { name: 'Thane', state: 'Maharashtra', lat: 19.2183, lng: 72.9781, popularHub: 'Ghodbunder Road / Viviana' },
  { name: 'Kolkata', state: 'West Bengal', lat: 22.5726, lng: 88.3639, popularHub: 'Salt Lake / Esplanade', aliases: ['Calcutta'] },
  { name: 'Ahmedabad', state: 'Gujarat', lat: 23.0225, lng: 72.5714, popularHub: 'SG Highway / Kalupur' },
  { name: 'Jaipur', state: 'Rajasthan', lat: 26.9124, lng: 75.7873, popularHub: 'Sindhi Camp / MI Road' },
  { name: 'Surat', state: 'Gujarat', lat: 21.1702, lng: 72.8311, popularHub: 'Adajan / Ring Road' },
  { name: 'Lucknow', state: 'Uttar Pradesh', lat: 26.8467, lng: 80.9462, popularHub: 'Gomti Nagar / Charbagh' },
  { name: 'Chandigarh', state: 'Chandigarh', lat: 30.7333, lng: 76.7794, popularHub: 'Sector 17 / Tribune Chowk' },
  { name: 'Kochi', state: 'Kerala', lat: 9.9312, lng: 76.2673, popularHub: 'Edappally / Vyttila Hub', aliases: ['Cochin'] },
  { name: 'Indore', state: 'Madhya Pradesh', lat: 22.7196, lng: 75.8577, popularHub: 'Vijay Nagar / Bhawarkua' },
  { name: 'Bhopal', state: 'Madhya Pradesh', lat: 23.2599, lng: 77.4126, popularHub: 'MP Nagar / Habibganj' },
  { name: 'Bhubaneswar', state: 'Odisha', lat: 20.2961, lng: 85.8245, popularHub: 'Jayadev Vihar / Master Canteen' },
  { name: 'Patna', state: 'Bihar', lat: 25.5941, lng: 85.1376, popularHub: 'Boring Road / Gandhi Maidan' },
  { name: 'Guwahati', state: 'Assam', lat: 26.1445, lng: 91.7362, popularHub: 'GS Road / Khanapara' },
  { name: 'Nagpur', state: 'Maharashtra', lat: 21.1458, lng: 79.0882, popularHub: 'Zero Mile / MIHAN' },

  // Telangana & Hyderabad Metro Corridors
  { name: 'Beeramguda', state: 'Telangana', lat: 17.5152, lng: 78.2995, popularHub: 'NH-65 Beeramguda Kaman / Ameenpur' },
  { name: 'Patancheru', state: 'Telangana', lat: 17.5287, lng: 78.2644, popularHub: 'Patancheru Bus Stand / ORR Exit 3' },
  { name: 'Miyapur', state: 'Telangana', lat: 17.4968, lng: 78.3614, popularHub: 'Miyapur X Roads / Metro Station' },
  { name: 'Kukatpally', state: 'Telangana', lat: 17.4948, lng: 78.3996, popularHub: 'KPHB Colony / JNTU' },
  { name: 'Gachibowli', state: 'Telangana', lat: 17.4401, lng: 78.3489, popularHub: 'Financial District / ORR Junction' },
  { name: 'Madhapur', state: 'Telangana', lat: 17.4483, lng: 78.3915, popularHub: 'HITEC City / Cyber Towers' },
  { name: 'Secunderabad', state: 'Telangana', lat: 17.4399, lng: 78.4983, popularHub: 'Paradise Circle / JBS' },
  { name: 'Shamshabad', state: 'Telangana', lat: 17.2403, lng: 78.4294, popularHub: 'RGIA Airport Approach / NH-44' },
  { name: 'LB Nagar', state: 'Telangana', lat: 17.3457, lng: 78.5522, popularHub: 'LB Nagar Ring Road / Vijayawada Hwy' },
  { name: 'Uppal', state: 'Telangana', lat: 17.4058, lng: 78.5591, popularHub: 'Uppal X Roads / Warangal Hwy' },
  { name: 'Kompally', state: 'Telangana', lat: 17.5376, lng: 78.4847, popularHub: 'NH-44 Medchal Road' },
  { name: 'Medchal', state: 'Telangana', lat: 17.6297, lng: 78.4814, popularHub: 'NH-44 Medchal Checkpost' },
  { name: 'Kamareddy', state: 'Telangana', lat: 18.3204, lng: 78.3422, popularHub: 'NH-44 Kamareddy Bypass / Bus Stand' },
  { name: 'Nizamabad', state: 'Telangana', lat: 18.6725, lng: 78.0941, popularHub: 'Nizamabad Bypass / Dichpally' },
  { name: 'Sangareddy', state: 'Telangana', lat: 17.614, lng: 78.0816, popularHub: 'Sangareddy X Roads / NH-65' },
  { name: 'Siddipet', state: 'Telangana', lat: 18.1019, lng: 78.852, popularHub: 'Rajiv Rahadari / Komati Cheruvu' },
  { name: 'Karimnagar', state: 'Telangana', lat: 18.4386, lng: 79.1288, popularHub: 'Telangana Chowk / Bus Stand' },
  { name: 'Warangal', state: 'Telangana', lat: 17.9689, lng: 79.5941, popularHub: 'Kazipet / Hanamkonda' },
  { name: 'Hanamkonda', state: 'Telangana', lat: 18.0072, lng: 79.5583, popularHub: 'Subedari / KU Cross' },
  { name: 'Khammam', state: 'Telangana', lat: 17.2473, lng: 80.1514, popularHub: 'Wyra Road / Bypass' },
  { name: 'Nalgonda', state: 'Telangana', lat: 17.0575, lng: 79.269, popularHub: 'Clock Tower / Addanki Hwy' },
  { name: 'Suryapet', state: 'Telangana', lat: 17.1399, lng: 79.6238, popularHub: 'NH-65 Khammam Cross' },
  { name: 'Miryalaguda', state: 'Telangana', lat: 16.8722, lng: 79.566, popularHub: 'Sagar Road / Bypass' },
  { name: 'Mahbubnagar', state: 'Telangana', lat: 16.7488, lng: 78.0035, popularHub: 'Jadcherla NH-44 / Clock Tower' },
  { name: 'Jadcherla', state: 'Telangana', lat: 16.7634, lng: 78.1404, popularHub: 'NH-44 Polepally Junction' },
  { name: 'Adilabad', state: 'Telangana', lat: 19.6641, lng: 78.532, popularHub: 'NH-44 Mavala Bypass' },
  { name: 'Nirmal', state: 'Telangana', lat: 19.0964, lng: 78.343, popularHub: 'NH-44 Mancherial Cross' },
  { name: 'Mancherial', state: 'Telangana', lat: 18.8714, lng: 79.4443, popularHub: 'IB Chowrasta / Godavari Bridge' },
  { name: 'Jagtial', state: 'Telangana', lat: 18.7895, lng: 78.912, popularHub: 'New Bus Stand / Bypass' },
  { name: 'Zahirabad', state: 'Telangana', lat: 17.6815, lng: 77.6075, popularHub: 'NH-65 Zaheerabad Bypass' },

  // Andhra Pradesh Cities & Highway Corridors
  { name: 'Visakhapatnam', state: 'Andhra Pradesh', lat: 17.6868, lng: 83.2185, popularHub: 'MVP Colony / Maddilapalem', aliases: ['Vizag'] },
  { name: 'Vijayawada', state: 'Andhra Pradesh', lat: 16.5062, lng: 80.648, popularHub: 'Benz Circle / PNBS' },
  { name: 'Guntur', state: 'Andhra Pradesh', lat: 16.3067, lng: 80.4365, popularHub: 'Brodipet / Autonagar NH-16' },
  { name: 'Tirupati', state: 'Andhra Pradesh', lat: 13.6288, lng: 79.4192, popularHub: 'Alipiri / Renigunta Bypass' },
  { name: 'Rajahmundry', state: 'Andhra Pradesh', lat: 17.0005, lng: 81.804, popularHub: 'Diwancheruvu / Gokavaram', aliases: ['Rajamahendravaram'] },
  { name: 'Kakinada', state: 'Andhra Pradesh', lat: 16.9891, lng: 82.2475, popularHub: 'Sarpavaram Junction / Bhanugudi' },
  { name: 'Nellore', state: 'Andhra Pradesh', lat: 14.4426, lng: 79.9865, popularHub: 'Atmakur Bus Stand / NH-16' },
  { name: 'Kurnool', state: 'Andhra Pradesh', lat: 15.8281, lng: 78.0373, popularHub: 'NH-44 Bellary Chowrasta' },
  { name: 'Anantapur', state: 'Andhra Pradesh', lat: 14.6819, lng: 77.6006, popularHub: 'NH-44 Tapovanam Bypass' },
  { name: 'Kadapa', state: 'Andhra Pradesh', lat: 14.4673, lng: 78.8242, popularHub: 'Seven Roads / Bypass' },
  { name: 'Ongole', state: 'Andhra Pradesh', lat: 15.5057, lng: 80.0499, popularHub: 'Addanki Bus Stand / NH-16' },
  { name: 'Eluru', state: 'Andhra Pradesh', lat: 16.7107, lng: 81.0952, popularHub: 'Asram / NH-16 Bypass' },

  // Karnataka, Tamil Nadu & Kerala
  { name: 'Mysuru', state: 'Karnataka', lat: 12.2958, lng: 76.6394, popularHub: 'Infosys Campus / Ring Road', aliases: ['Mysore'] },
  { name: 'Mangaluru', state: 'Karnataka', lat: 12.9141, lng: 74.856, popularHub: 'Pumpwell / Lalbagh', aliases: ['Mangalore'] },
  { name: 'Hubballi', state: 'Karnataka', lat: 15.3647, lng: 75.124, popularHub: 'Vidyanagar / PB Road', aliases: ['Hubli'] },
  { name: 'Belagavi', state: 'Karnataka', lat: 15.8497, lng: 74.4977, popularHub: 'Rani Chennamma Circle', aliases: ['Belgaum'] },
  { name: 'Shivamogga', state: 'Karnataka', lat: 13.9299, lng: 75.5681, popularHub: 'B.H. Road / Bus Terminal', aliases: ['Shimoga'] },
  { name: 'Tumakuru', state: 'Karnataka', lat: 13.3379, lng: 77.1173, popularHub: 'KYATSANDRA / NH-48' },
  { name: 'Coimbatore', state: 'Tamil Nadu', lat: 11.0168, lng: 76.9558, popularHub: 'Gandhipuram / Neelambur' },
  { name: 'Madurai', state: 'Tamil Nadu', lat: 9.9252, lng: 78.1198, popularHub: 'Mattuthavani / Bypass' },
  { name: 'Tiruchirappalli', state: 'Tamil Nadu', lat: 10.7905, lng: 78.7047, popularHub: 'Chatram / Central Bus Stand', aliases: ['Trichy'] },
  { name: 'Salem', state: 'Tamil Nadu', lat: 11.6643, lng: 78.146, popularHub: 'Five Roads / New Bus Stand' },
  { name: 'Vellore', state: 'Tamil Nadu', lat: 12.9165, lng: 79.1325, popularHub: 'VIT / Green Circle NH-48' },
  { name: 'Hosur', state: 'Tamil Nadu', lat: 12.7409, lng: 77.8253, popularHub: 'Attibele Border / Bus Stand' },
  { name: 'Puducherry', state: 'Puducherry', lat: 11.9416, lng: 79.8083, popularHub: 'Indira Gandhi Square / ECR', aliases: ['Pondicherry'] },
  { name: 'Thiruvananthapuram', state: 'Kerala', lat: 8.5241, lng: 76.9366, popularHub: 'Technopark / Thampanoor', aliases: ['Trivandrum'] },
  { name: 'Kozhikode', state: 'Kerala', lat: 11.2588, lng: 75.7804, popularHub: 'Thondayad Bypass / Mavoor Road', aliases: ['Calicut'] },
  { name: 'Thrissur', state: 'Kerala', lat: 10.5276, lng: 76.2144, popularHub: 'Mannuthy Bypass / Swaraj Round' },

  // West, North, Central & East India
  { name: 'Vadodara', state: 'Gujarat', lat: 22.3072, lng: 73.1812, popularHub: 'Alkapuri / Express Highway', aliases: ['Baroda'] },
  { name: 'Rajkot', state: 'Gujarat', lat: 22.3039, lng: 70.8022, popularHub: 'Gondal Chowkdi / 150ft Ring' },
  { name: 'Vapi', state: 'Gujarat', lat: 20.3893, lng: 72.9106, popularHub: 'GIDC / NH-48 Gunjan' },
  { name: 'Nashik', state: 'Maharashtra', lat: 19.9975, lng: 73.7898, popularHub: 'Dwarka Circle / Mumbai Naka' },
  { name: 'Chhatrapati Sambhajinagar', state: 'Maharashtra', lat: 19.8762, lng: 75.3433, popularHub: 'Cidco / Jalna Road', aliases: ['Aurangabad'] },
  { name: 'Kolhapur', state: 'Maharashtra', lat: 16.705, lng: 74.2433, popularHub: 'Tavade Hotel NH-48 / CBS' },
  { name: 'Lonavala', state: 'Maharashtra', lat: 18.7557, lng: 73.4091, popularHub: 'Expressway Exit / Kumar Chowk' },
  { name: 'Solapur', state: 'Maharashtra', lat: 17.6599, lng: 75.9064, popularHub: 'NH-65 Pune Bypass' },
  { name: 'Goa', state: 'Goa', lat: 15.4909, lng: 73.8278, popularHub: 'Panaji / Madgaon', aliases: ['Panaji', 'Panjim', 'Madgaon'] },
  { name: 'Udaipur', state: 'Rajasthan', lat: 24.5854, lng: 73.7125, popularHub: 'Fatehpura / NH-48 Bypass' },
  { name: 'Jodhpur', state: 'Rajasthan', lat: 26.2389, lng: 73.0243, popularHub: 'Paota / Shastri Nagar' },
  { name: 'Kota', state: 'Rajasthan', lat: 25.2138, lng: 75.8648, popularHub: 'Nayapura / Talwandi' },
  { name: 'Ajmer', state: 'Rajasthan', lat: 26.4499, lng: 74.6399, popularHub: 'Dargah / Kishangarh Bypass' },
  { name: 'Kanpur', state: 'Uttar Pradesh', lat: 26.4499, lng: 80.3319, popularHub: 'Civil Lines / Mall Road' },
  { name: 'Agra', state: 'Uttar Pradesh', lat: 27.1767, lng: 78.0081, popularHub: 'Yamuna Expressway / Taj East' },
  { name: 'Varanasi', state: 'Uttar Pradesh', lat: 25.3176, lng: 82.9739, popularHub: 'Cantt / Lanka', aliases: ['Banaras', 'Kashi'] },
  { name: 'Prayagraj', state: 'Uttar Pradesh', lat: 25.4358, lng: 81.8463, popularHub: 'Civil Lines / Jhunsi', aliases: ['Allahabad'] },
  { name: 'Meerut', state: 'Uttar Pradesh', lat: 28.9845, lng: 77.7064, popularHub: 'Partapur / Delhi-Meerut Exp' },
  { name: 'Dehradun', state: 'Uttarakhand', lat: 30.3165, lng: 78.0322, popularHub: 'ISBT / Rajpur Road' },
  { name: 'Haridwar', state: 'Uttarakhand', lat: 29.9457, lng: 78.1642, popularHub: 'Ranipur More / Chandi Ghat' },
  { name: 'Rishikesh', state: 'Uttarakhand', lat: 30.0869, lng: 78.2676, popularHub: 'Tapovan / Natraj Chowk' },
  { name: 'Amritsar', state: 'Punjab', lat: 31.634, lng: 74.8723, popularHub: 'Golden Temple Corridor / Bypass' },
  { name: 'Ludhiana', state: 'Punjab', lat: 30.901, lng: 75.8573, popularHub: 'Ferozepur Road / Samrala Chowk' },
  { name: 'Jalandhar', state: 'Punjab', lat: 31.326, lng: 75.5762, popularHub: 'PAP Chowk / Model Town' },
  { name: 'Shimla', state: 'Himachal Pradesh', lat: 31.1048, lng: 77.1734, popularHub: 'ISBT Tutikandi / Victory Tunnel' },
  { name: 'Srinagar', state: 'Jammu & Kashmir', lat: 34.0837, lng: 74.7973, popularHub: 'Lal Chowk / Pantha Chowk' },
  { name: 'Jammu', state: 'Jammu & Kashmir', lat: 32.7266, lng: 74.857, popularHub: 'Bahu Plaza / Narwal Bypass' },
  { name: 'Ranchi', state: 'Jharkhand', lat: 23.3441, lng: 85.3096, popularHub: 'Lalpur / Kantatoli' },
  { name: 'Jamshedpur', state: 'Jharkhand', lat: 22.8046, lng: 86.2029, popularHub: 'Bistupur / Sakchi' },
  { name: 'Raipur', state: 'Chhattisgarh', lat: 21.2514, lng: 81.6296, popularHub: 'Telibandha / Tatibandh' },
  { name: 'Bilaspur', state: 'Chhattisgarh', lat: 22.0797, lng: 82.1409, popularHub: 'Nehru Chowk / High Court Road' },
  { name: 'Cuttack', state: 'Odisha', lat: 20.4625, lng: 85.883, popularHub: 'Badambadi / Link Road' },
  { name: 'Siliguri', state: 'West Bengal', lat: 26.7271, lng: 88.3953, popularHub: 'Sevoke Road / Junction' },
  { name: 'Durgapur', state: 'West Bengal', lat: 23.5204, lng: 87.3119, popularHub: 'City Centre / NH-19' },
  { name: 'Gwalior', state: 'Madhya Pradesh', lat: 26.2183, lng: 78.1828, popularHub: 'City Centre / Jhansi Road' },
  { name: 'Jabalpur', state: 'Madhya Pradesh', lat: 23.1815, lng: 79.9864, popularHub: 'Civic Centre / Madan Mahal' },
  { name: 'Ujjain', state: 'Madhya Pradesh', lat: 23.1765, lng: 75.7885, popularHub: 'Nanakheda / Freeganj' },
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
    from: 'Mumbai',
    to: 'Pune',
    distanceKm: 150,
    durationHours: '3h 10m',
    typicalPriceInr: 420,
    corridor: 'Mumbai–Pune Expressway via Lonavala',
  },
  {
    from: 'Delhi',
    to: 'Jaipur',
    distanceKm: 280,
    durationHours: '4h 45m',
    typicalPriceInr: 620,
    corridor: 'Delhi–Mumbai Expressway & NH 48',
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

export function filterIndianCities(query: string, limit = 10): IndianCity[] {
  const lower = (query || '').trim().toLowerCase();
  if (!lower) return INDIAN_CITIES.slice(0, limit);

  const scored = INDIAN_CITIES.map((city, idx) => {
    const nameL = city.name.toLowerCase();
    const stateL = city.state.toLowerCase();
    const hubL = city.popularHub.toLowerCase();
    const aliasesL = (city.aliases || []).map((a) => a.toLowerCase());

    let score = 0;
    if (nameL === lower || aliasesL.includes(lower)) score = 100;
    else if (nameL.startsWith(lower) || aliasesL.some((a) => a.startsWith(lower))) score = 80;
    else if (nameL.includes(lower) || aliasesL.some((a) => a.includes(lower))) score = 60;
    else if (hubL.includes(lower)) score = 40;
    else if (stateL.includes(lower)) score = 20;

    // Slight priority boost for Hyderabad & Telangana hubs so Hyderabad leads location listings
    const hyderabadBoost =
      city.name === 'Hyderabad' ? 15 : city.state === 'Telangana' ? 4 : 0;

    return { city, score, hyderabadBoost, idx };
  })
    .filter((entry) => entry.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.hyderabadBoost - a.hyderabadBoost ||
        a.idx - b.idx
    );

  return scored.slice(0, limit).map((e) => e.city);
}

export function findCityCoordinates(cityName: string): IndianCity {
  const lower = (cityName || '').trim().toLowerCase();
  if (!lower) return INDIAN_CITIES[0];
  const exact = INDIAN_CITIES.find(
    (c) =>
      c.name.toLowerCase() === lower ||
      (c.aliases || []).some((a) => a.toLowerCase() === lower)
  );
  if (exact) return exact;
  const matched = INDIAN_CITIES.find(
    (c) =>
      lower.includes(c.name.toLowerCase()) ||
      c.name.toLowerCase().includes(lower) ||
      (c.aliases || []).some(
        (a) => lower.includes(a.toLowerCase()) || a.toLowerCase().includes(lower)
      )
  );
  return matched || INDIAN_CITIES[0];
}

export function matchCityCoordinates(cityName: string): IndianCity | null {
  const lower = (cityName || '').trim().toLowerCase();
  if (lower.length < 2) return null;
  const exact = INDIAN_CITIES.find(
    (c) =>
      c.name.toLowerCase() === lower ||
      (c.aliases || []).some((a) => a.toLowerCase() === lower)
  );
  if (exact) return exact;
  return (
    INDIAN_CITIES.find(
      (c) =>
        c.name.toLowerCase().startsWith(lower) ||
        lower.includes(c.name.toLowerCase()) ||
        (c.aliases || []).some((a) => a.toLowerCase().startsWith(lower))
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
