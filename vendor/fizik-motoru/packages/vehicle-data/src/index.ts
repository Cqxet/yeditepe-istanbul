/**
 * @ccs/vehicle-data — genel giriş noktası.
 *
 * Veri kaynağı (provenance) modeli ve doğrulayıcısı (Aşama 0); modifiye
 * parçası şeması (Aşama 5).
 */
export {
  PROVENANCES,
  isSourced,
  validateProvenance,
  summarizeProvenance,
} from './schemas/provenance.ts';
export type {
  Provenance,
  SourceRef,
  Sourced,
  ProvenanceIssue,
  ProvenanceSummary,
} from './schemas/provenance.ts';
export { PART_CATEGORIES, validatePart } from './schemas/part.ts';
export type { Axle, Vec3Tuple, PartCategory, SourcedMassElement, PartEffect, PartDefinition, CompoundId } from './schemas/part.ts';
export { AXLE_ADJUSTMENT_KEYS, axleAdjustabilityIssues, damperIssues, damperScale, rangeIssues } from './schemas/adjustability.ts';
export type { Adjustability, AxleAdjustability, AxleAdjustmentKey, DamperAdjustSpec, PartAdjustment, RangeSpec } from './schemas/adjustability.ts';
export { E46_M3_SOURCES, E46_M3_SOURCE_IDS } from './vehicles/e46-m3-eu/sources.ts';
export { E46_M3_EU_SPECS } from './vehicles/e46-m3-eu/specs.ts';
export { E46_M3_EU_ESTIMATES } from './vehicles/e46-m3-eu/estimates.ts';
export { E46_M3_SLOTS, e46M3EuModel } from './vehicles/e46-m3-eu/model.ts';
export type { E46M3Model, E46M3ModelOverrides } from './vehicles/e46-m3-eu/model.ts';
export { E46_M3_CATALOG, catalogSlots } from './parts/e46-m3-catalog.ts';
