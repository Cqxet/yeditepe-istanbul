// Yol ağı v2 oyun içi doğrulama (Aşama 3). Yalnızca geliştirme sürümünde, main.js DEV bloğundan yüklenir.
//   await __yt.netTest.see('ad', x, z, { h, back, yaw, pitch })  → .shots/see/<ad>.png
const yieldNow = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); });

export function installNetTest(yt) {
  const { world, renderer } = yt;
  const T = { progress: '' };
  const save = (tag, name, ext, body) => fetch(`/__shots/save?tag=${tag}&name=${name}&ext=${ext}`, { method: 'POST', body });

  async function ready(x, z, ms = 60000) {
    const t0 = performance.now();
    while (performance.now() - t0 < ms) {
      if (world.isReadyAt(x, z) && !world.isPending()) return true;
      world.updateTiles(x, z, 40);
      await yieldNow();
    }
    return false;
  }

  // (x, z) noktasına back metre geriden, h metre yukarıdan bak
  T.see = async (name, x, z, { h = 35, back = 35, yaw = 0, tod = null, traffic = false } = {}) => {
    yt.freezePerf();
    const W = 1280, H = 800, pr = renderer.getPixelRatio();
    const cx = x - Math.sin(yaw) * back, cz = z - Math.cos(yaw) * back;
    yt.setMode('freecam'); yt.fly(cx, 200, cz, yaw, -0.5);
    await ready(x, z);
    const g = world.findNearestRoad(x, z, 60), y = g ? g[1] : world.terrainHeightAt(x, z) ?? 0;
    renderer.setPixelRatio(1); renderer.setSize(W, H, false); yt.camera.aspect = W / H; yt.camera.updateProjectionMatrix();
    if (tod) yt.applyTOD(tod);
    yt.fly(cx, y + h, cz, yaw, -Math.atan2(h, back || 0.01));
    if (!traffic) for (const a of yt.traffic.cars) a.active = false;
    for (let i = 0; i < 25; i++) { await yieldNow(); yt.renderNow(); }
    const png = await new Promise((r) => { yt.renderNow(); renderer.domElement.toBlob(r, 'image/png'); });
    await save('see', name, 'png', png);
    renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight, false); yt.camera.aspect = innerWidth / innerHeight; yt.camera.updateProjectionMatrix();
    return name;
  };
  T.ready = ready;
  yt.netTest = T;
  return T;
}
