// Araç kataloğu (saf veri, Three.js'siz): oyun, trafik ve fizik (src/physics) aynı tanımı kullanır.
// geo: eski sokak/ticari model kimliği, hq: oyuncu gerçek PBR GLB, thq: hafif trafik PBR GLB
export const P = {
  common: [0xf2f2f0, 0xf2f2f0, 0xe3e5e8, 0x17191d, 0x2b3038, 0x8d949c, 0xa7adb4, 0x9c2823, 0x21497a, 0x4d6577, 0x5b2a28, 0xbfb19a],
  yellow: [0xf2b01e],
};

export const CATALOG = {
  taxi: { geo: 'egea', hq: 'egea_real', thq: 'sedan', name: 'İstanbul Taksi (Fiat Egea)', colors: P.yellow, w: 0.2, p: 0.03, kw: 85, kg: 1350, vmax: 180, grip: 0.86, sign: true },
  egea: { geo: 'egea', hq: 'egea_real', thq: 'sedan', name: 'Fiat Egea (Gerçek)', colors: P.common, w: 0.13, p: 0.17, kw: 70, kg: 1260, vmax: 185, grip: 0.86 },
  leon: { geo: 'leon', hq: 'leon_real', thq: 'hatchback', name: 'Seat Leon FR (2022)', colors: [0xb3201f, 0x1d4f9c, 0xf0f0ee, 0x3b4047, 0x15171a, 0x2f7d8c], w: 0.07, p: 0.1, kw: 150, kg: 1460, vmax: 225, grip: 0.96 },
  polo: { geo: 'golf', hq: 'polo_real', thq: 'compact', name: 'VW Polo Plus (2021)', colors: [0x1f5aa6, 0xf0f0ee, 0xb3201f, 0x17191d, 0xd8a21a], w: 0.05, p: 0.08, kw: 85, kg: 1180, vmax: 195, grip: 0.90 },
  astra: { geo: 'focus', hq: 'astra_real', thq: 'hatchback', name: 'Opel Astra GTC', colors: [0xc41e24, 0xf0f0ee, 0x15171a, 0x1f4f8c, 0xd8b218], w: 0.04, p: 0.06, kw: 132, kg: 1390, vmax: 220, grip: 0.95 },
  ds3: { geo: 'i20', hq: 'ds3_real', thq: 'compact', name: 'Citroën DS3 Racing', colors: [0xf2f2f0, 0x17191d, 0x6f7780, 0x1f4f8c, 0xb3201f], w: 0, p: 0, kw: 152, kg: 1240, vmax: 235, grip: 1.0 }, // yalnız garajdan
  crafter: { geo: 'transit', hq: 'crafter_real', thq: 'minivan', name: 'VW Crafter', colors: [0xf2f2f0, 0x1f3f78, 0x2b3038, 0xb3201f], w: 0.03, p: 0.02, kw: 130, kg: 2500, vmax: 165, grip: 0.78, rwd: true },
  clio: { geo: 'clio', hq: 'compact', name: 'Renault Clio', colors: P.common, w: 0.11, p: 0.17, kw: 67, kg: 1150, vmax: 180, grip: 0.86 },
  corolla: { geo: 'corolla', hq: 'sedan', name: 'Toyota Corolla', colors: P.common, w: 0.08, p: 0.11, kw: 97, kg: 1370, vmax: 190, grip: 0.88 },
  passat: { geo: 'passat', hq: 'sedan', name: 'VW Passat', colors: P.common, w: 0.07, p: 0.08, kw: 110, kg: 1480, vmax: 220, grip: 0.92 },
  bmw3: { geo: 'bmw3', hq: 'sedan', name: 'BMW 3 Serisi', colors: [0x15171a, 0xf0f0ee, 0x1f3f78, 0x6f7780], w: 0.04, p: 0.05, kw: 140, kg: 1500, vmax: 240, grip: 1.0, rwd: true },
  duster: { geo: 'duster', hq: 'offroad', name: 'Dacia Duster', colors: P.common, w: 0.05, p: 0.07, kw: 85, kg: 1300, vmax: 175, grip: 0.82 },
  togg: { geo: 'togg', hq: 'suv', name: 'Togg T10X', colors: [0x30597e, 0xf0f0ee, 0x8e1c26, 0x3d4549, 0xc6bfb0], w: 0.04, p: 0.05, kw: 160, kg: 2100, vmax: 185, grip: 0.95, rwd: true, ev: true },
  octavia: { geo: 'octavia', hq: 'wagon', name: 'Skoda Octavia Combi', colors: P.common, w: 0.03, p: 0.05, kw: 110, kg: 1400, vmax: 215, grip: 0.9 },
  doblo: { geo: 'doblo', hq: 'minivan', name: 'Fiat Doblo', colors: [0xf0f0ee, 0xf0f0ee, 0xd8dadd, 0x1f3f78], w: 0.05, p: 0.07, kw: 77, kg: 1450, vmax: 165, grip: 0.8 },
  ranger: { geo: 'ranger', hq: 'pickup', name: 'Ford Ranger', colors: P.common, w: 0.02, p: 0.02, kw: 125, kg: 2100, vmax: 175, grip: 0.8, rwd: true },
  turkuaz: { geo: 'corolla', hq: 'sedan', name: 'Turkuaz Taksi', colors: [0x1f9ea8], w: 0.05, p: 0.01, kw: 97, kg: 1400, vmax: 185, grip: 0.87, sign: true },
  siyahtaksi: { geo: 'vito', hq: 'minivan', name: 'Siyah Taksi (Vito)', colors: [0x111214], w: 0.02, p: 0.01, kw: 120, kg: 2100, vmax: 190, grip: 0.82, rwd: true, sign: true },
  golf: { geo: 'golf', hq: 'hatchback', name: 'VW Golf', colors: P.common, w: 0.06, p: 0.09, kw: 110, kg: 1310, vmax: 220, grip: 0.94 },
  focus: { geo: 'focus', hq: 'hatchback', name: 'Ford Focus', colors: P.common, w: 0.05, p: 0.07, kw: 92, kg: 1320, vmax: 200, grip: 0.92 },
  i20: { geo: 'i20', hq: 'compact', name: 'Hyundai i20', colors: P.common, w: 0.06, p: 0.09, kw: 74, kg: 1120, vmax: 185, grip: 0.86 },
  megane: { geo: 'megane', hq: 'sedan', name: 'Renault Megane', colors: P.common, w: 0.08, p: 0.1, kw: 85, kg: 1330, vmax: 190, grip: 0.88 },
  civic: { geo: 'civic', hq: 'sedan', name: 'Honda Civic', colors: P.common, w: 0.06, p: 0.07, kw: 95, kg: 1320, vmax: 205, grip: 0.92 },
  mercedes: { geo: 'mercedes', hq: 'sedan', name: 'Mercedes E Serisi', colors: [0x111214, 0x111214, 0xe9eaec, 0x5c636b], w: 0.04, p: 0.04, kw: 145, kg: 1720, vmax: 240, grip: 0.98, rwd: true },
  qashqai: { geo: 'qashqai', hq: 'suv', name: 'Nissan Qashqai', colors: P.common, w: 0.05, p: 0.07, kw: 103, kg: 1420, vmax: 195, grip: 0.86 },
  captur: { geo: 'captur', hq: 'suv', name: 'Renault Captur', colors: [0xd9822b, 0xf2f2f0, 0x21497a, 0x3b4047, 0x9c2823], w: 0.04, p: 0.06, kw: 74, kg: 1240, vmax: 175, grip: 0.84 },
  tucson: { geo: 'tucson', hq: 'suv', name: 'Hyundai Tucson', colors: P.common, w: 0.05, p: 0.06, kw: 132, kg: 1600, vmax: 200, grip: 0.87 },
  range: { geo: 'range', hq: 'offroad', name: 'Range Rover', colors: [0x111214, 0xf2f2f0, 0x3a4a3f, 0x6f7780], w: 0.015, p: 0.02, kw: 260, kg: 2450, vmax: 225, grip: 0.9, rwd: true },
  vito: { geo: 'vito', hq: 'minivan', name: 'Mercedes Vito', colors: [0x111214, 0xf0f0ee, 0x6f7780], w: 0.03, p: 0.03, kw: 120, kg: 2100, vmax: 190, grip: 0.82, rwd: true },
  polis: { geo: 'polis', hq: 'egea_real', thq: 'sedan', name: 'Polis Aracı (Egea)', colors: [0xf4f5f7], w: 0.02, p: 0.006, kw: 125, kg: 1500, vmax: 215, grip: 0.95 },
  polissuv: { geo: 'polissuv', hq: 'suv', name: 'Polis SUV', colors: [0xf4f5f7], w: 0.01, p: 0.004, kw: 140, kg: 1900, vmax: 200, grip: 0.9 },
  ambulans: { geo: 'ambulans', name: 'Ambulans', colors: [0xf6f6f4], w: 0.012, p: 0.003, kw: 125, kg: 2900, vmax: 165, grip: 0.76, rwd: true },
  super: { geo: 'super', hq: 'sport', name: 'Süper Spor', colors: [0xc01f24, 0xf2c21a, 0xe8742a, 0x1b1d21], w: 0.005, p: 0.004, kw: 450, kg: 1480, vmax: 325, grip: 1.2, rwd: true },
  coupe: { geo: 'coupe', hq: 'coupe', name: 'Spor Kupe', colors: [0x1f4e8c, 0xc01f24, 0x1b1d21, 0xe9c21c], w: 0.01, p: 0.01, kw: 220, kg: 1420, vmax: 270, grip: 1.1, rwd: true },
  transit: { geo: 'transit', hq: 'crafter_real', thq: 'minivan', name: 'Ford Transit', colors: [0xf0f0ee, 0xf0f0ee, 0xe0e2e5, 0x1f3f78], w: 0.04, p: 0.02, kw: 96, kg: 2300, vmax: 160, grip: 0.76, rwd: true },
  dolmus: { geo: 'transit', hq: 'crafter_real', thq: 'minivan', name: 'Sarı Dolmuş (Crafter)', colors: P.yellow, w: 0.04, p: 0, kw: 110, kg: 2600, vmax: 155, grip: 0.76, rwd: true },
  bus: { geo: 'bus', name: 'İETT Otobüsü', colors: [0xf2c11e, 0xd7263d, 0x2a6db0, 0x6b3f8e], w: 0.05, p: 0, kw: 220, kg: 12500, vmax: 100, grip: 0.62, rwd: true },
  truck: { geo: 'truck', name: 'Kamyonet', colors: [0xf0f0ee, 0x2b4d7c, 0xa8322a], w: 0.03, p: 0, kw: 130, kg: 6000, vmax: 120, grip: 0.66, rwd: true },
};
export const LEGACY = { hatchback: 'clio', sport: 'coupe' };
export const typeOf = (t) => (CATALOG[t] ? t : LEGACY[t] || 'taxi');
