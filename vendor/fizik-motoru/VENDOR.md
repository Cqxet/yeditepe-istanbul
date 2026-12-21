# fizik-motoru (gömülü kopya)

Oyunun araç fiziği, ayrı depo olarak geliştirilen kendi fizik motorumuzdan gelir:
https://github.com/Cqxet/fizik-motoru

- Kaynak dal: `phase-10/garage-3d`
- Kaynak commit: `2aa570eea86f3c7e6752af3c5f13a62685f05aa7` (Aşama 10, 2026-12-21)
- Alınan paketler: `packages/physics-core`, `packages/vehicle-data` (yalnızca `src/` ve `package.json`, değiştirilmeden)

Bu klasördeki dosyalar elle düzenlenmez. Fizik motorunda değişiklik ana depoda yapılır, sonra kopya yenilenir:

```
scripts/sync-fizik-motoru.sh <fizik-motoru klasörü>
```

Paketler npm çalışma alanı (workspaces) olarak bağlanır: `npm install` sonrası `@ccs/physics-core` ve `@ccs/vehicle-data`
adlarıyla içe aktarılır. Kaynak TypeScript'tir (yalnız silinebilir tür sözdizimi); Vite derlerken, Node 22.18+ testlerde
türleri kendisi siler.
