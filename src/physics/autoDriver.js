// Oyun tuşları (W/S/A/D/Boşluk) → fizik motorunun araç kontrolleri.
// Oyuncu vites ve debriyajla uğraşmaz: otomatik vites, kalkışta devir kontrollü debriyaj, durunca S ile geri vites.
// Pedallar ve direksiyon rampalıdır (fizik-motoru DriverInput ile aynı yaklaşım): dijital tuş fiziğe adım fonksiyonu gibi girmesin.
const approach = (x, t, rise, fall, dt) => (t > x ? Math.min(t, x + rise * dt) : Math.max(t, x - fall * dt));
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

export function createAutoDriver(params) {
  const ratios = params.drivetrain.gearbox.ratios, maxGear = ratios.length;
  const revLimit = params.engine.revLimit.speed, idle = params.engine.idle.speed;
  const maxSteer = params.steering.maxSteeringWheelAngle;
  const s = { gear: 1, sinceShift: 9, throttle: 0, brake: 0, handbrake: 0, steering: 0, reverse: false };
  const SHIFT_T = 0.22, UP = 0.93 * revLimit, LAUNCH = Math.max(idle * 2.6, 0.36 * revLimit);
  return {
    state: s,
    reset() { Object.assign(s, { gear: 1, sinceShift: 9, throttle: 0, brake: 0, handbrake: 0, steering: 0, reverse: false }); },
    /**
     * keys: { up, down, left, right, handbrake }; vf: ileri hız (m/s, gövde x); rpm: motor açısal hızı (rad/s); dt: fizik adımı.
     * Döner: VehicleControls.
     */
    update(keys, vf, omega, dt) {
      s.sinceShift += dt;
      const av = Math.abs(vf);
      // yön seçimi: neredeyse dururken S geri vitese, W ileri vitese alır
      if (!s.reverse && keys.down && !keys.up && vf < 0.6) { s.reverse = true; s.gear = -1; s.sinceShift = 0; }
      else if (s.reverse && keys.up && !keys.down && vf > -0.6) { s.reverse = false; s.gear = 1; s.sinceShift = 0; }
      const gas = s.reverse ? keys.down : keys.up, stop = s.reverse ? keys.up : keys.down;
      // otomatik vites (ileri)
      if (!s.reverse && s.sinceShift > 0.5) {
        if (omega > UP && s.gear < maxGear) { s.gear++; s.sinceShift = 0; }
        else if (s.gear > 1) {
          const lower = omega * ratios[s.gear - 2] / ratios[s.gear - 1];
          const want = gas ? omega < 0.45 * revLimit && lower < 0.85 * revLimit : lower < 0.6 * revLimit; // gazda erken, boşta/frende geç
          if (want && lower > idle * 1.05) { s.gear--; s.sinceShift = 0; }
          else if (av < 2.5 && s.gear > 1) { s.gear = 1; s.sinceShift = 0; }
        }
      }
      s.throttle = approach(s.throttle, gas ? 1 : 0, 4, 8, dt);
      s.brake = approach(s.brake, stop ? 1 : 0, 6, 8, dt);
      s.handbrake = approach(s.handbrake, keys.handbrake ? 1 : 0, 8, 8, dt);
      const limit = maxSteer * 25 / (25 + av), rate = 6 * 15 / (15 + av);
      s.steering = approach(s.steering, keys.left ? limit : keys.right ? -limit : 0, rate, rate, dt);
      const shifting = s.sinceShift < SHIFT_T;
      // debriyaj: vites değişiminde basılı; kalkışta devir kontrollü; yavaşken frende ya da gazsızken ayrık (stop etmesin)
      let clutch = 0;
      if (shifting) clutch = 1;
      else if (av < 6) clutch = !gas ? (av < 3 ? 1 : 0) : clamp((LAUNCH - omega) / (0.2 * revLimit), 0, 1);
      if (keys.handbrake && av < 8) clutch = 1;
      return {
        throttle: shifting ? 0 : s.throttle, brake: s.brake, handbrake: s.handbrake, steering: s.steering,
        clutch, gear: s.gear, ignition: true, starter: omega < idle * 0.4,
      };
    },
  };
}
