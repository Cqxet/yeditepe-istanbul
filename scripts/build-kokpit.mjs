// Kokpit (iç mekân) modelini oyuna hazırlama.
//   node scripts/build-kokpit.mjs <girdi.glb> <çıktı.glb> [--doku 1024] [--egim <düğüm>=<derece>]
// Yapılanlar:
//   - Modeldeki ışıklar (KHR_lights_punctual) silinir: oyunun sahnesine girip her şeyi aydınlatırdı.
//   - Gerçek kırılmalı cam (KHR_materials_transmission/volume) basit saydam cama çevrilir: Three.js'te transmission
//     sahneyi ayrı bir geçişte bir kez daha çizdirir (pahalı) ve ön camın ardını bulanıklaştırır.
//   - Aynı malzemeli kardeş parçalar birleştirilir (çizim çağrısı azalır). Adlı düğümler ve hiyerarşi korunur:
//     direksiyon düğümü (ör. Steering_Wheel_Pivot) kendi alt parçalarıyla ayrı kalır, kokpit onu döndürür.
//   - --egim: adı verilen düğümün dönüşü x ekseni çevresinde verilen açıyla değiştirilir (modelin kendi ekseninde).
//     Görüntüden/yapay zekâyla üretilen modellerde direksiyon kolonu çoğu kez ters eğik gelir (yüzü aşağı bakar);
//     kolon düğümü bu açıyla doğru eğime getirilir. Yön: modelin sürücü tarafı +z ise eksi açı yüzü yukarı çevirir.
//   - Dokular WebP (en çok --doku piksel), meshopt sıkıştırma (oyundaki diğer modeller gibi).
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, join, prune, weld, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const [IN, OUT] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!IN || !OUT) { console.error('Kullanım: node scripts/build-kokpit.mjs <girdi.glb> <çıktı.glb> [--doku 1024]'); process.exit(1); }
const TEX = +flag('doku', 1024);
const EGIM = flag('egim', null);

await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptEncoder });
const doc = await io.read(IN);
const root = doc.getRoot();
const count = () => {
  let tri = 0, prim = 0;
  for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { prim++; tri += (p.getIndices()?.getCount() ?? p.getAttribute('POSITION').getCount()) / 3; }
  return { mesh: root.listMeshes().length, prim, tri };
};
console.log('girdi:', count());

// kolon eğimi
if (EGIM) {
  const [ad, der] = EGIM.split('=');
  const n = root.listNodes().find((x) => x.getName() === ad);
  if (!n) throw new Error('--egim: düğüm yok: ' + ad);
  const eski = n.getRotation(), a = (+der * Math.PI) / 180;
  n.setRotation([Math.sin(a / 2), 0, 0, Math.cos(a / 2)]);
  console.log('eğim:', ad, 'x', ((2 * Math.asin(eski[0]) * 180) / Math.PI).toFixed(1), '° →', (+der).toFixed(1), '°');
}

// ışıklar
let isik = 0;
for (const ext of root.listExtensionsUsed()) if (ext.extensionName === 'KHR_lights_punctual') {
  for (const n of root.listNodes()) if (n.getExtension('KHR_lights_punctual')) { n.setExtension('KHR_lights_punctual', null); isik++; }
  ext.dispose();
}
// kırılmalı cam → saydam cam (alfa yoksa 0,2)
let cam = 0;
for (const m of root.listMaterials()) {
  const tr = m.getExtension('KHR_materials_transmission');
  if (!tr) continue;
  const c = m.getBaseColorFactor();
  m.setBaseColorFactor([c[0], c[1], c[2], Math.min(c[3], 0.2)]).setAlphaMode('BLEND').setDoubleSided(true);
  m.setExtension('KHR_materials_transmission', null).setExtension('KHR_materials_volume', null);
  cam++;
}
for (const ext of root.listExtensionsUsed()) if (['KHR_materials_transmission', 'KHR_materials_volume'].includes(ext.extensionName)) ext.dispose();
console.log('silinen ışık:', isik, '· saydama çevrilen cam malzemesi:', cam);

await doc.transform(dedup(), weld(), join({ keepNamed: false }), prune());
console.log('birleştirmeden sonra:', count());
await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [TEX, TEX] }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(OUT, doc);
console.log('çıktı:', OUT, (fs.statSync(OUT).size / 1e6).toFixed(2), 'MB', count());
