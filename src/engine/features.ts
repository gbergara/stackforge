// Feature flags for advice/experiments that are not ready for normal play. Defaults stay off so a new system cannot
// surprise a player or change an old save's behaviour until it is polished and explicitly enabled (tests toggle them).
export interface FeatureFlags {
  /** [#280] quarterly C-level relocation review card and mail */
  cfoRelocationAdvice: boolean;
  /** [#279] CFO/Finance footprint and integration review card, mail and actions */
  cfoFootprintReview: boolean;
  /** [#321] experimental Rust/WASM workforce scan; off in normal play, enabled only by the benchmark/challenger */
  rustWorkforce: boolean;
  /** [#321] Phase 2 feature-flag cutover: read budget/team payroll through the columnar Workforce model */
  workforceCutover: boolean;
}
export const FEATURES: FeatureFlags = {
  cfoRelocationAdvice: false,
  cfoFootprintReview: false,
  rustWorkforce: false,
  workforceCutover: false,
};
