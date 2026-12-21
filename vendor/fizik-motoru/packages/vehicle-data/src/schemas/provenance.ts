/**
 * Veri kaynağı (provenance) modeli — MASTER_PROMPT §2.4.
 *
 * Araç ve parça dosyalarındaki her fiziksel sayı bir `Sourced` kaydıdır ve
 * şu üç sınıftan birine aittir:
 *
 *  - measured   : Güvenilir test veya üretici verisi. En az bir kaynak zorunlu.
 *  - calibrated : Gerçek performans verisine göre ayarlanmış parametre. Hangi
 *                 referans veriye göre ayarlandığını gösteren kaynak ve
 *                 kalibrasyon yöntemini anlatan not zorunlu.
 *  - estimated  : Doğrulanmamış mühendislik varsayımı. Varsayımı ve gerekçesini
 *                 anlatan not zorunlu. Kaynak isteğe bağlı (ör. benzer aracın
 *                 verisinden türetildiyse).
 *
 * Değerler veri dosyasında SI cinsinden saklanır. Kaynak belge başka birim
 * kullanıyorsa orijinal değer `original` alanında korunur; böylece dönüşüm
 * hataları geriye doğru denetlenebilir.
 */

export type Provenance = 'measured' | 'calibrated' | 'estimated';

export const PROVENANCES: readonly Provenance[] = ['measured', 'calibrated', 'estimated'];

export interface SourceRef {
  readonly id: string;
  readonly title: string;
  readonly url?: string;
  /** Belgede değerin bulunduğu yer (sayfa, tablo, dakika vb.). */
  readonly locator?: string;
  readonly accessed?: string;
}

export interface Sourced<T = number> {
  /** SI cinsinden değer. */
  readonly value: T;
  /** SI birim etiketi (ör. "kg", "m", "N*m", "kg*m^2"). Yalnızca belgeleme amaçlı. */
  readonly unit: string;
  readonly provenance: Provenance;
  /** `SourceRef.id` listesi. */
  readonly sources?: readonly string[];
  /** Varsayım, kalibrasyon yöntemi veya bağlam açıklaması. */
  readonly note?: string;
  /** Tahmini mutlak belirsizlik (değerle aynı birimde, ±). */
  readonly uncertainty?: number;
  /** Kaynaktaki orijinal değer ve birim, ör. { value: 343, unit: "PS" }. */
  readonly original?: { readonly value: number | string; readonly unit: string };
}

export interface ProvenanceIssue {
  readonly path: string;
  readonly message: string;
}

export interface ProvenanceSummary {
  readonly measured: number;
  readonly calibrated: number;
  readonly estimated: number;
  readonly total: number;
}

function isRecord(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x);
}

/** Bir düğümün Sourced kaydı olup olmadığını yapısal olarak belirler. */
export function isSourced(x: unknown): x is Sourced<unknown> & Record<string, unknown> {
  return isRecord(x) && 'value' in x && 'provenance' in x;
}

function hasText(x: unknown): boolean {
  return typeof x === 'string' && x.trim().length > 0;
}

function checkValue(value: unknown, path: string, issues: ProvenanceIssue[]): void {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) issues.push({ path, message: 'değer sonlu bir sayı olmalı' });
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => checkValue(v, `${path}[${i}]`, issues));
  }
}

function checkSourced(node: Record<string, unknown>, path: string, known: ReadonlySet<string>, issues: ProvenanceIssue[]): void {
  const p = node['provenance'];
  if (typeof p !== 'string' || !(PROVENANCES as readonly string[]).includes(p)) {
    issues.push({ path, message: `geçersiz provenance: ${JSON.stringify(p)}` });
    return;
  }
  if (!hasText(node['unit'])) issues.push({ path, message: 'SI birim etiketi (unit) zorunlu' });
  checkValue(node['value'], `${path}.value`, issues);

  const sources = node['sources'];
  const sourceList: unknown[] = Array.isArray(sources) ? sources : [];
  if (sources !== undefined && !Array.isArray(sources)) {
    issues.push({ path, message: 'sources bir dizi olmalı' });
  }
  for (const s of sourceList) {
    if (typeof s !== 'string' || !known.has(s)) {
      issues.push({ path, message: `bilinmeyen kaynak: ${JSON.stringify(s)}` });
    }
  }

  const u = node['uncertainty'];
  if (u !== undefined && (typeof u !== 'number' || !Number.isFinite(u) || u < 0)) {
    issues.push({ path, message: 'uncertainty negatif olmayan sonlu bir sayı olmalı' });
  }

  switch (p as Provenance) {
    case 'measured':
      if (sourceList.length === 0) issues.push({ path, message: 'ölçülmüş veri en az bir kaynak gerektirir' });
      break;
    case 'calibrated':
      if (sourceList.length === 0) issues.push({ path, message: 'kalibre veri, referans alınan kaynağı gerektirir' });
      if (!hasText(node['note'])) issues.push({ path, message: 'kalibre veri, yöntemi anlatan not gerektirir' });
      break;
    case 'estimated':
      if (!hasText(node['note'])) issues.push({ path, message: 'tahmini veri, varsayımı anlatan not gerektirir' });
      break;
  }
}

/**
 * Bir veri ağacındaki bütün Sourced kayıtlarını doğrular.
 * Ağaçta Sourced olmayan çıplak sayılar da hata sayılır: fiziksel bir sayının
 * kaynağı belirsiz bırakılamaz. Yalnızca `allowBareNumbersAt` içindeki yollar
 * (ör. şema sürümü) muaf tutulur.
 */
export function validateProvenance(
  tree: unknown,
  knownSources: ReadonlySet<string>,
  options: { readonly allowBareNumbersAt?: ReadonlySet<string> } = {},
): ProvenanceIssue[] {
  const issues: ProvenanceIssue[] = [];
  const allow = options.allowBareNumbersAt ?? new Set<string>();

  const walk = (node: unknown, path: string): void => {
    if (isSourced(node)) {
      checkSourced(node, path, knownSources, issues);
      return;
    }
    if (typeof node === 'number') {
      if (!allow.has(path)) issues.push({ path, message: 'kaynağı belirtilmemiş çıplak sayı' });
      return;
    }
    if (Array.isArray(node)) {
      node.forEach((child, i) => walk(child, `${path}[${i}]`));
      return;
    }
    if (isRecord(node)) {
      for (const [k, v] of Object.entries(node)) walk(v, path === '' ? k : `${path}.${k}`);
    }
  };

  walk(tree, '');
  return issues;
}

/** Veri setinin ne kadarının ölçülmüş/kalibre/tahmini olduğunu sayar (raporlama için). */
export function summarizeProvenance(tree: unknown): ProvenanceSummary {
  const counts = { measured: 0, calibrated: 0, estimated: 0 };
  const walk = (node: unknown): void => {
    if (isSourced(node)) {
      const p = node.provenance;
      if (p === 'measured' || p === 'calibrated' || p === 'estimated') counts[p]++;
      return;
    }
    if (Array.isArray(node)) node.forEach(walk);
    else if (isRecord(node)) Object.values(node).forEach(walk);
  };
  walk(tree);
  return { ...counts, total: counts.measured + counts.calibrated + counts.estimated };
}
