import type {
  LocationOrigin,
  LocationPrivacyLevel,
  SpecimenContext,
  UserFieldDetails,
} from '../types/communityPosts.js';

export type PinDecision = 'pin_approximate' | 'pin_exact' | 'pin_district' | 'keep_private';

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
}

/** Feature categories aligned with Earth Talk's canonical geoscience taxonomy. */
export const USER_FEATURE_CATEGORIES: ReadonlyArray<SelectOption> = [
  { value: 'rock', label: 'Rock' },
  { value: 'mineral', label: 'Mineral' },
  { value: 'fossil', label: 'Fossil' },
  { value: 'geological_structure', label: 'Geological structure' },
  { value: 'geological_layer', label: 'Geological layer / strata' },
  { value: 'geomorphology', label: 'Landform / geomorphology' },
  { value: 'volcanic_feature', label: 'Volcanic feature' },
  { value: 'hydrogeological_feature', label: 'Hydrogeological feature' },
  { value: 'mining_observation', label: 'Mining observation' },
  { value: 'engineering_geology', label: 'Engineering geology' },
  { value: 'other_geoscience', label: 'Other geoscience feature' },
  { value: 'unknown', label: 'Unknown / Not sure' },
];

export const SPECIMEN_CONTEXT_OPTIONS: ReadonlyArray<SelectOption<SpecimenContext>> = [
  { value: 'in_situ_outcrop', label: 'In-situ outcrop' },
  { value: 'road_cut_exposure', label: 'Road-cut exposure' },
  { value: 'loose_float_talus', label: 'Loose float / talus' },
  { value: 'stream_cobble', label: 'Stream / river cobble' },
  { value: 'quarry_mine', label: 'Quarry / mine working' },
  { value: 'hand_sample_core', label: 'Hand sample / core' },
  { value: 'other', label: 'Other setting' },
  { value: 'not_sure', label: 'Not sure' },
];

export const LOCATION_ORIGIN_LABELS: Record<LocationOrigin, string> = {
  photo_exif: 'Photo EXIF GPS',
  live_gps: 'Live device GPS',
  manual_map: 'Manual coordinates',
  district_only: 'District / place name only',
};

export const PRIVACY_DECISION_LABELS: Record<PinDecision, string> = {
  pin_approximate: 'Approximate (~2 km · Recommended)',
  pin_exact: 'Exact location (Public)',
  pin_district: 'District only (Public)',
  keep_private: 'Keep private (Saved to My Earth Talk)',
};

export const PHOTO_GUIDANCE_TIPS: ReadonlyArray<{ title: string; detail: string }> = [
  {
    title: 'Sharp focus & natural daylight',
    detail: 'Hold steady in clear daylight so grain, colour, and fracture texture stay readable.',
  },
  {
    title: 'Include a scale reference',
    detail: 'Place a coin, pen, field hammer, or ruler beside the rock or feature when safe.',
  },
  {
    title: 'Close-up + wider outcrop',
    detail: 'Send a clear main shot and add a wider site angle or fresh surface if available.',
  },
];

export function formatFeatureCategoryLabel(value?: string | null): string {
  if (!value) return '';
  const match = USER_FEATURE_CATEGORIES.find((opt) => opt.value === value);
  if (match) return match.label;
  return value
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function formatSpecimenContextLabel(value?: string | null): string {
  if (!value) return '';
  const normalized = value === 'outcrop_in_situ' ? 'in_situ_outcrop' : value;
  const match = SPECIMEN_CONTEXT_OPTIONS.find((opt) => opt.value === normalized);
  if (match) return match.label;
  return value.replace(/_/g, ' ');
}

export function formatPrivacyPolicyNotice(precision: LocationPrivacyLevel): string {
  switch (precision) {
    case 'exact':
      return 'Exact GPS coordinates are published as selected by the contributor.';
    case 'approximate':
      return 'Generalized (~2 km) coordinates are published; exact GPS coordinates stay private.';
    case 'district':
      return 'District-level area is published; exact coordinates remain protected.';
    case 'private':
    default:
      return 'Location coordinates are withheld from public view and stored privately for the contributor.';
  }
}

export function generateClientId(prefix = 'sub'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function countPopulatedFieldDetails(details: UserFieldDetails): number {
  let count = 0;
  if (details.user_feature_category) count += 1;
  if (details.specimen_context) count += 1;
  if (typeof details.has_scale_reference === 'boolean') count += 1;
  if (typeof details.has_fresh_surface === 'boolean') count += 1;
  if (details.observation_date?.trim()) count += 1;
  if (details.geological_surroundings?.trim()) count += 1;
  if (details.preliminary_interpretation?.trim()) count += 1;
  if (details.additional_notes?.trim()) count += 1;
  return count;
}

export function hasAnyFieldDetails(details?: UserFieldDetails | null): boolean {
  if (!details) return false;
  return countPopulatedFieldDetails(details) > 0;
}

export function cleanFieldDetailsPayload(details: UserFieldDetails): UserFieldDetails | undefined {
  const cleaned: UserFieldDetails = {
    ...(details.user_feature_category ? { user_feature_category: details.user_feature_category } : {}),
    ...(details.specimen_context ? { specimen_context: details.specimen_context } : {}),
    ...(typeof details.has_scale_reference === 'boolean'
      ? { has_scale_reference: details.has_scale_reference }
      : {}),
    ...(typeof details.has_fresh_surface === 'boolean'
      ? { has_fresh_surface: details.has_fresh_surface }
      : {}),
    ...(details.observation_date?.trim()
      ? { observation_date: details.observation_date.trim() }
      : {}),
    ...(details.geological_surroundings?.trim()
      ? { geological_surroundings: details.geological_surroundings.trim() }
      : {}),
    ...(details.preliminary_interpretation?.trim()
      ? { preliminary_interpretation: details.preliminary_interpretation.trim() }
      : {}),
    ...(details.additional_notes?.trim()
      ? { additional_notes: details.additional_notes.trim() }
      : {}),
  };
  return Object.keys(cleaned).length > 0 ? cleaned : undefined;
}

export interface PersistedWebSubmissionDraft {
  clientSubmissionId: string;
  savedAt: string;
  inputText: string;
  postTitle: string;
  fieldDetails: UserFieldDetails;
  preferredPrivacy: PinDecision;
  location: {
    latitude: string;
    longitude: string;
    accuracyMeters: number | null;
    locationOrigin: LocationOrigin | null;
    district: string;
    sector: string;
    cell: string;
    village: string;
    locationNote: string;
  };
  primaryPhoto?: {
    fileName: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/heic';
    base64: string;
    caption: string;
  } | null;
}

const DRAFT_KEY_PREFIX = 'et_field_submission_draft_v1_';

function draftStorageKey(userId: string): string {
  return `${DRAFT_KEY_PREFIX}${userId}`;
}

export function loadWebSubmissionDraft(userId?: string): PersistedWebSubmissionDraft | null {
  if (!userId || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(draftStorageKey(userId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedWebSubmissionDraft;
    if (!parsed || typeof parsed.clientSubmissionId !== 'string') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveWebSubmissionDraft(
  userId: string | undefined,
  draft: PersistedWebSubmissionDraft
): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    // Keep photo in draft only when compact enough for localStorage (~2.5 MB base64)
    const canKeepPhoto = Boolean(draft.primaryPhoto && draft.primaryPhoto.base64.length <= 2_600_000);
    const payload: PersistedWebSubmissionDraft = {
      ...draft,
      primaryPhoto: canKeepPhoto ? draft.primaryPhoto : null,
    };
    window.localStorage.setItem(draftStorageKey(userId), JSON.stringify(payload));
  } catch {
    // Retry without inline image bytes if quota is tight
    try {
      const metadataOnly: PersistedWebSubmissionDraft = {
        ...draft,
        primaryPhoto: null,
      };
      window.localStorage.setItem(draftStorageKey(userId), JSON.stringify(metadataOnly));
    } catch {
      // Ignore storage quota restrictions gracefully
    }
  }
}

export function clearWebSubmissionDraft(userId?: string): void {
  if (!userId || typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(draftStorageKey(userId));
  } catch {
    // Ignore
  }
}
