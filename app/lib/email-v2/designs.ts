/**
 * Compatibility surface for the five layout presets.
 * Legacy design and preset ids resolve through resolveLayoutId.
 */
export {
  EMAIL_LAYOUTS as EMAIL_DESIGNS,
  EMAIL_LAYOUT_IDS as GALLERY_DESIGN_IDS,
  LEGACY_DESIGN_TO_LAYOUT as LEGACY_PRESET_TO_DESIGN,
  getEmailLayout as getEmailDesignById,
  isLegacyDesignId as isLegacyPresetId,
  resolveLayoutId as resolveDesignId,
  isEmailLayoutId,
  getEmailLayout,
  resolveLayoutId,
} from "./layouts";
