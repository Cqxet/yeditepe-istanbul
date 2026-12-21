// Oyunun düzlemsel çarpışma kuralları (bina, duvar, bariyer, su, yüksek basamak) ile fizik gövdesinin buluşması.
// Kare sonunda araç engelli bir noktaya geldiyse: hareketin yalnız x ya da yalnız z bileşeni serbestse duvara sürtünerek kayar
// (engel yönündeki hız %22 ile geri seker), hiçbiri serbest değilse eski konuma döner. Araç zaten gömülüyse dokunulmaz (çıkabilsin).
// free(x, z): araç bu noktada durabilir mi; embedded: eski konum da engelli mi.
export function resolveBlock(phys, pose, prevX, prevZ, free, embedded, dt) {
  const nx = pose.x, nz = pose.z;
  if (Math.hypot(nx - prevX, nz - prevZ) < 1e-5) return false;
  const pl = phys.getPlanar(), damp = Math.exp(-3.5 * dt);
  let fix = null;
  if (free(nx, prevZ)) fix = { tx: nx, tz: prevZ, vx: pl.vx * damp, vz: -0.22 * pl.vz };
  else if (free(prevX, nz)) fix = { tx: prevX, tz: nz, vx: -0.22 * pl.vx, vz: pl.vz * damp };
  else if (embedded) return false;
  else fix = { tx: prevX, tz: prevZ, vx: -0.22 * pl.vx, vz: -0.22 * pl.vz };
  phys.setPlanar({ dx: fix.tx - nx, dz: fix.tz - nz, vx: fix.vx, vz: fix.vz, w: pl.w * 0.5 });
  phys.getPose(pose);
  return true;
}
