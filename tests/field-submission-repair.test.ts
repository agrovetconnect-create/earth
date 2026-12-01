/**
 * Earth Talk — Field Observation Submission Repair & Integration Regression Suite
 *
 * Verifies:
 *   A. Minimal primary-photo-only submission AND full 8-field FieldDetails submission
 *   B. Taxonomy, specimen context normalization, tri-state flags, and media role aliases
 *   C. Location origin (`photo_exif`, `live_gps`, `manual_map`, `district_only`),
 *      >= 0.5 km EXIF/GPS mismatch reporting, and privacy-scoped retrieval (`private`, `district`, `approximate`)
 *   D. GeoAI prompt separation of contributor-reported notes + honest `insufficient_image` persistence vs strict rejection
 *   E. Idempotent retry (`client_submission_id` on photo submission & mobile chat, `client_attachment_id` on attachments, pin confirmation)
 *   F. Owner editing of all 8 `field_details` fields via `communityPostService.updatePost`, server-backed `SubmissionReceipt`,
 *      migration `059_field_observation_metadata.sql` safety, and Web/Mobile wiring contracts
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  photoSubmissionService,
  normalizeSpecimenContext,
  normalizeMediaRole,
  type PhotoSubmissionInput,
} from '../src/services/photo-submission.service.js';
import { mobileChatService } from '../src/services/mobile-chat.service.js';
import { communityPostService } from '../src/services/community-post.service.js';
import { geoscienceIntelligenceService } from '../src/services/geoscience-intelligence.service.js';
import { observationRepository } from '../src/repositories/observation.repository.js';
import { communityPostRepository } from '../src/repositories/community-post.repository.js';
import { publicObservationRepository } from '../src/repositories/public-observation.repository.js';
import { GeologicalAnalysisError } from '../src/ai/geological.types.js';
import { buildGeologicalUserPrompt } from '../src/ai/geological.prompt.js';
import { buildIntelligenceUserPrompt } from '../src/ai/geoscience-intelligence.prompt.js';
import { buildExifJpegBuffer } from '../src/utils/exif-gps.js';
import type { Viewer } from '../src/utils/user-auth.js';

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err: unknown) {
    failed++;
    console.log(`FAIL  ${name}`);
    console.log(`      ${err instanceof Error ? err.message : String(err)}`);
  }
}

function section(title: string): void {
  console.log(`\n${'-'.repeat(72)}\n${title}\n${'-'.repeat(72)}`);
}

const ROOT = process.cwd();
const read = (relPath: string): string => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

const VALID_PNG_BASE64 = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(220, 3),
]).toString('base64');

const VALID_JPEG_BASE64 = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
  Buffer.alloc(220, 7),
]).toString('base64');

function mockBasaltIntel(captured?: { lastParams?: any }) {
  return async (params: any) => {
    if (captured) captured.lastParams = params;
    return {
      base: {
        observationCategory: 'rock',
        observationSubcategory: 'igneous',
        primaryClassification: 'igneous',
        confidence: 'moderate',
        confidenceScore: 0.78,
      },
      primaryHypothesis: 'Possible vesicular volcanic basalt',
      geologicalContextNote: 'Consistent with Virunga volcanic terrain.',
      observedFromMedia: ['Dark aphanitic groundmass', 'Sub-millimetre vesicles'],
      uncertainties: ['Fresh internal grain boundary not fully resolved'],
      followUpQuestions: ['Was the rock attached to an outcrop or loose float?'],
      summary: 'OBSERVED: dark vesicular texture. INFERRED: possible basalt. UNKNOWN: exact mineral ratios.',
      alternativeHypotheses: [{ label: 'Scoria' }, { label: 'Andesite' }],
      scientificLimitations: 'Macroscopic photo only; thin section not performed.',
      recommendedFieldChecks: ['Photograph a fresh broken surface with a coin for scale.'],
      safetyNote: 'Wear eye protection when examining loose quarry blocks.',
      baseAnalysis: {
        is_rock: true,
        observation_category: 'rock',
        observation_subcategory: 'igneous',
        observation_type: 'volcanic_rock',
        is_geoscience_relevant: true,
        primary_classification: 'igneous',
        possible_name: 'Basalt',
        confidence: 'moderate',
        confidence_score: 0.78,
        primary_interpretation: 'Possible vesicular volcanic basalt.',
        geological_context: 'Consistent with Virunga volcanic terrain.',
        observed_features: ['Dark aphanitic groundmass', 'Sub-millimetre vesicles'],
        diagnostic_features: ['Fine-grained dark matrix', 'Vesicular cavities'],
        reasoning: 'OBSERVED: dark vesicular surface. INFERRED: possible volcanic basalt. UNKNOWN: plagioclase chemistry.',
        alternative_possibilities: ['Scoria'],
        uncertainties: ['Degree of weathering unknown'],
        limitations: ['Visual assessment only'],
        recommended_next_steps: ['Include a coin or ruler in daylight close-up.'],
        questions_for_user: ['Is the specimen attached to bedrock?'],
        safety_note: 'Stay clear of unstable slope faces.',
        blocked_claims: [],
      },
    };
  };
}

function mockInsufficientIntel() {
  return async () => ({
    base: {
      observationCategory: 'insufficient_image',
      observationSubcategory: 'unreadable_photo',
      primaryClassification: 'insufficient_image',
      confidence: 'insufficient',
      confidenceScore: 0.1,
    },
    primaryHypothesis: 'Insufficient visual detail',
    geologicalContextNote: null,
    observedFromMedia: [],
    uncertainties: ['Severe motion blur prevents grain inspection'],
    followUpQuestions: ['Can you take a sharper daylight close-up?'],
    summary: 'Image lacks sharp detail.',
    alternativeHypotheses: [],
    scientificLimitations: 'Blurry frame.',
    recommendedFieldChecks: ['Hold camera steady in daylight.'],
    safetyNote: 'Standard field caution.',
    baseAnalysis: {
      is_rock: false,
      observation_category: 'insufficient_image',
      observation_subcategory: 'unreadable_photo',
      observation_type: 'insufficient_image',
      is_geoscience_relevant: true,
      primary_classification: 'insufficient_image',
      possible_name: null,
      confidence: 'insufficient',
      confidence_score: 0.1,
      primary_interpretation: 'Too blurry for reliable visual analysis.',
      geological_context: null,
      observed_features: [],
      diagnostic_features: [],
      reasoning: 'Blurry image.',
      alternative_possibilities: [],
      uncertainties: ['Severe blur'],
      limitations: ['Camera motion blur obscures surface grain.'],
      recommended_next_steps: ['Retake closer in natural daylight.'],
      questions_for_user: ['Can you attach a clearer close-up?'],
      safety_note: 'Standard caution.',
      blocked_claims: [],
    },
  });
}

// =============================================================================
// A. Minimal & Complete Submission Scenarios
// =============================================================================
section('A. Minimal & Complete Submission Scenarios');

await test('photoSubmissionService succeeds with ONLY a primary photo (no optional field metadata required)', async () => {
  const origIntel = geoscienceIntelligenceService.analyzeIntelligence;
  (geoscienceIntelligenceService as any).analyzeIntelligence = mockBasaltIntel();

  const viewer: Viewer = {
    userId: 'field-repair-user-a1',
    publicUserId: 'ET-USR-REPAIR-A1',
    displayName: 'Field Minimalist',
    role: 'user',
  };

  try {
    const result = await photoSubmissionService.submitObservation(
      {
        content_base64: VALID_PNG_BASE64,
        mime_type: 'image/png',
      },
      viewer,
      '10.0.1.1'
    );

    assert.equal(result.status, 'completed');
    assert.ok(result.passport_id.startsWith('RT-'));
    assert.equal(result.field_details, null);
    assert.equal(result.ai_analysis_status, 'completed');
    assert.equal(result.is_public, false);
    assert.equal(result.receipt.passport_id, result.passport_id);
    assert.equal(result.receipt.privacy_status, 'private');
    assert.equal(result.receipt.media_status, 'stored');
    assert.equal(result.receipt.media_count, 1);
  } finally {
    geoscienceIntelligenceService.analyzeIntelligence = origIntel;
  }
});

await test('photoSubmissionService persists all 8 structured field_details fields + forwards them to GeoAI', async () => {
  const origIntel = geoscienceIntelligenceService.analyzeIntelligence;
  const captured: { lastParams?: any } = {};
  (geoscienceIntelligenceService as any).analyzeIntelligence = mockBasaltIntel(captured);

  const viewer: Viewer = {
    userId: 'field-repair-user-a2',
    publicUserId: 'ET-USR-REPAIR-A2',
    displayName: 'Field Detailed',
    role: 'user',
  };

  try {
    const input: PhotoSubmissionInput = {
      content_base64: VALID_PNG_BASE64,
      mime_type: 'image/png',
      caption: 'Collected beside lava ridge roadcut',
      post_title: 'Musanze Roadcut Vesicular Block',
      field_details: {
        user_feature_category: 'volcanic_feature',
        specimen_context: 'road_cut_exposure',
        has_scale_reference: true,
        has_fresh_surface: false,
        observation_date: '2026-05-12',
        geological_surroundings: 'Fresh road excavation cutting dark layered lava flows',
        preliminary_interpretation: 'Possible basaltic flow margin',
        additional_notes: 'Heavy, dark grey, non-magnetic with a 100 RWF coin for scale',
      },
      location: {
        latitude: -1.4985,
        longitude: 29.6345,
        accuracy_meters: 14,
        district: 'Musanze',
        location_origin: 'live_gps',
        public_location_precision: 'approximate',
      },
      is_public: true,
    };

    const result = await photoSubmissionService.submitObservation(input, viewer, '10.0.1.2');

    assert.equal(captured.lastParams?.fieldContext?.user_feature_category, 'volcanic_feature');
    assert.equal(captured.lastParams?.fieldContext?.specimen_context, 'road_cut_exposure');
    assert.equal(captured.lastParams?.fieldContext?.has_scale_reference, true);
    assert.equal(captured.lastParams?.fieldContext?.has_fresh_surface, false);

    assert.ok(result.field_details);
    assert.equal(result.field_details?.user_feature_category, 'volcanic_feature');
    assert.equal(result.field_details?.specimen_context, 'road_cut_exposure');
    assert.equal(result.field_details?.has_scale_reference, true);
    assert.equal(result.field_details?.has_fresh_surface, false);
    assert.equal(result.field_details?.observation_date, '2026-05-12');
    assert.match(result.field_details?.geological_surroundings ?? '', /road excavation/i);
    assert.match(result.field_details?.preliminary_interpretation ?? '', /basaltic/i);
    assert.match(result.field_details?.additional_notes ?? '', /100 RWF coin/i);
    assert.equal(result.location?.origin, 'live_gps');
    assert.equal(result.receipt.location_origin, 'live_gps');
    assert.equal(result.receipt.privacy_status, 'public');
    assert.equal(result.receipt.location_precision, 'approximate');

    const post = await communityPostService.getPost(
      result.passport_id,
      { userId: viewer.userId, publicUserId: viewer.publicUserId, displayName: viewer.displayName }
    );
    assert.ok(post);
    assert.equal(post.field_details?.user_feature_category, 'volcanic_feature');
    assert.equal(post.field_details?.specimen_context, 'road_cut_exposure');
    assert.equal(post.location.location_origin, 'live_gps');
    assert.equal(post.ai_analysis_status, 'completed');
  } finally {
    geoscienceIntelligenceService.analyzeIntelligence = origIntel;
  }
});

// =============================================================================
// B. Taxonomy, Context Normalization & Media Role Aliases
// =============================================================================
section('B. Taxonomy, Context Normalization & Media Role Aliases');

await test('normalizeSpecimenContext and normalizeMediaRole normalize legacy and UI aliases deterministically', () => {
  assert.equal(normalizeSpecimenContext('outcrop_in_situ'), 'in_situ_outcrop');
  assert.equal(normalizeSpecimenContext('IN_SITU_OUTCROP'), 'in_situ_outcrop');
  assert.equal(normalizeSpecimenContext('stream_cobble'), 'stream_cobble');
  assert.equal(normalizeSpecimenContext('other'), 'other');
  assert.equal(normalizeSpecimenContext('not_sure'), 'not_sure');
  assert.equal(normalizeSpecimenContext('bogus_value'), null);
  assert.equal(normalizeSpecimenContext(''), null);

  assert.equal(normalizeMediaRole('primary', 'image'), 'main');
  assert.equal(normalizeMediaRole('scale', 'image'), 'close_up');
  assert.equal(normalizeMediaRole('closeup', 'image'), 'close_up');
  assert.equal(normalizeMediaRole('outcrop', 'image'), 'field');
  assert.equal(normalizeMediaRole('context', 'image'), 'context');
  assert.equal(normalizeMediaRole('primary', 'video'), 'video');
});

// =============================================================================
// C. Location Origin, EXIF/GPS Mismatch & Privacy Enforcement
// =============================================================================
section('C. Location Origin, EXIF/GPS Mismatch & Privacy Enforcement');

await test('EXIF GPS is recovered as photo_exif and >= 0.5 km mismatch against live GPS is reported accurately', async () => {
  const origIntel = geoscienceIntelligenceService.analyzeIntelligence;
  (geoscienceIntelligenceService as any).analyzeIntelligence = mockBasaltIntel();

  // Coordinates in Rubavu (-1.676, 29.26) vs Musanze (-1.50, 29.63) -> ~45 km apart
  const exifJpeg = buildExifJpegBuffer({
    latitude: -1.676,
    longitude: 29.26,
    altitudeMeters: 1520,
    capturedAt: '2026-05-01T10:15:00Z',
  });

  const viewer: Viewer = {
    userId: 'field-repair-user-c1',
    publicUserId: 'ET-USR-REPAIR-C1',
    displayName: 'EXIF Tester',
    role: 'user',
  };

  try {
    // 1. Photo-only with EXIF -> recovers photo_exif automatically
    const exifOnly = await photoSubmissionService.submitObservation(
      {
        content_base64: exifJpeg.toString('base64'),
        mime_type: 'image/jpeg',
      },
      viewer,
      '10.0.2.1'
    );
    assert.equal(exifOnly.exif_location?.has_gps, true);
    assert.equal(exifOnly.location?.origin, 'photo_exif');
    assert.ok(Math.abs((exifOnly.location?.latitude ?? 0) - -1.676) < 0.01);

    // 2. EXIF photo + distant live_gps -> computes gps_mismatch_km >= 0.5
    const mismatched = await photoSubmissionService.submitObservation(
      {
        content_base64: exifJpeg.toString('base64'),
        mime_type: 'image/jpeg',
        location: {
          latitude: -1.5,
          longitude: 29.63,
          accuracy_meters: 12,
          location_origin: 'live_gps',
          public_location_precision: 'private',
        },
      },
      viewer,
      '10.0.2.2'
    );
    assert.ok(mismatched.gps_mismatch_km !== null && mismatched.gps_mismatch_km > 20);
    assert.equal(mismatched.location?.origin, 'live_gps');
    assert.equal(mismatched.exif_location?.gps_mismatch_km, mismatched.gps_mismatch_km);
  } finally {
    geoscienceIntelligenceService.analyzeIntelligence = origIntel;
  }
});

await test('Private observations stay invisible to non-owners while owner sees exact details and coordinates', async () => {
  const origIntel = geoscienceIntelligenceService.analyzeIntelligence;
  (geoscienceIntelligenceService as any).analyzeIntelligence = mockBasaltIntel();

  const owner: Viewer = {
    userId: 'field-repair-user-c2',
    publicUserId: 'ET-USR-REPAIR-C2',
    displayName: 'Privacy Owner',
    role: 'user',
  };
  const stranger = {
    userId: 'field-repair-stranger',
    publicUserId: 'ET-USR-STRANGER',
    displayName: 'Stranger',
  };

  try {
    const res = await photoSubmissionService.submitObservation(
      {
        content_base64: VALID_JPEG_BASE64,
        mime_type: 'image/jpeg',
        is_public: false,
        location: {
          latitude: -1.9441,
          longitude: 30.0619,
          district: 'Gasabo',
          location_origin: 'manual_map',
          public_location_precision: 'private',
        },
      },
      owner,
      '10.0.2.3'
    );

    const ownerView = await communityPostService.getPost(res.passport_id, owner);
    assert.ok(ownerView, 'owner can read own private observation');
    assert.equal(ownerView.location.latitude, -1.9441);
    assert.equal(ownerView.location.location_origin, 'manual_map');

    const strangerView = await communityPostService.getPost(res.passport_id, stranger);
    assert.equal(strangerView, null, 'non-owner cannot view private observation');

    const anonView = await communityPostService.getPost(res.passport_id, null);
    assert.equal(anonView, null, 'anonymous visitor cannot view private observation');
  } finally {
    geoscienceIntelligenceService.analyzeIntelligence = origIntel;
  }
});

// =============================================================================
// D. GeoAI Prompt Separation & Honest insufficient_evidence Handling
// =============================================================================
section('D. GeoAI Prompt Separation & Honest insufficient_evidence Handling');

await test('GeoAI prompt builders label user field_details explicitly as unverified contributor notes', () => {
  const fieldCtx = {
    user_feature_category: 'mineral',
    specimen_context: 'quarry_mine',
    has_scale_reference: true,
    has_fresh_surface: true,
    observation_date: '2026-05-10',
    geological_surroundings: 'Pegmatite vein in schist',
    preliminary_interpretation: 'Possible cassiterite crystal',
    additional_notes: 'Heavy dark prismatic crystal',
  };

  const basePrompt = buildGeologicalUserPrompt({
    userCaption: 'Found in mine pit',
    fieldContext: fieldCtx,
  });
  assert.match(basePrompt, /USER-PROVIDED FIELD DETAILS \(unverified contributor notes/);
  assert.match(basePrompt, /Contributor feature category: mineral/);
  assert.match(basePrompt, /Contributor's preliminary idea: Possible cassiterite crystal/);

  const intelPrompt = buildIntelligenceUserPrompt({
    media: [{ viewType: 'overview' }, { viewType: 'closeup' }],
    userDescription: 'Found in mine pit',
    fieldContext: fieldCtx,
    context: {
      nearbyObservations: { available: false, count: 0, items: [] },
      community: { available: false, questionCount: 0, evidenceCount: 0 },
      geologicalContext: { available: false, note: null },
    } as any,
  });
  assert.match(intelPrompt, /USER-PROVIDED DESCRIPTION \(unverified contributor statement/);
  assert.match(intelPrompt, /USER-PROVIDED FIELD DETAILS \(unverified contributor notes/);
});

await test('insufficient_image persists honestly when allow_insufficient_evidence=true without inventing a rock name', async () => {
  const origIntel = geoscienceIntelligenceService.analyzeIntelligence;
  (geoscienceIntelligenceService as any).analyzeIntelligence = mockInsufficientIntel();

  const viewer: Viewer = {
    userId: 'field-repair-user-d1',
    publicUserId: 'ET-USR-REPAIR-D1',
    displayName: 'Blurry Tester',
    role: 'user',
  };

  try {
    // 1. Strict legacy path still rejects when allow_insufficient_evidence is omitted
    await assert.rejects(
      () =>
        photoSubmissionService.submitObservation(
          {
            content_base64: VALID_PNG_BASE64,
            mime_type: 'image/png',
          },
          viewer,
          '10.0.3.1'
        ),
      (err: unknown) => err instanceof GeologicalAnalysisError && err.category === 'INSUFFICIENT_IMAGE_QUALITY'
    );

    // 2. Chat / mobile submission with allow_insufficient_evidence: true saves honestly
    const saved = await photoSubmissionService.submitObservation(
      {
        content_base64: VALID_PNG_BASE64,
        mime_type: 'image/png',
        allow_insufficient_evidence: true,
        field_details: {
          geological_surroundings: 'Riverbank boulder in Nyabarongo valley',
        },
      },
      viewer,
      '10.0.3.2'
    );

    assert.equal(saved.category, 'insufficient_image');
    assert.equal(saved.primary_classification, 'insufficient_image');
    assert.equal(saved.possible_name, null);
    assert.equal(saved.ai_analysis_status, 'insufficient_evidence');
    assert.equal(saved.evidence_state, 'insufficient_evidence');
    assert.equal(saved.receipt.ai_analysis_status, 'insufficient_evidence');
    assert.match(saved.primary_interpretation, /insufficient/i);
    assert.equal(saved.field_details?.geological_surroundings, 'Riverbank boulder in Nyabarongo valley');
  } finally {
    geoscienceIntelligenceService.analyzeIntelligence = origIntel;
  }
});

// =============================================================================
// E. Idempotency & Duplicate Prevention
// =============================================================================
section('E. Idempotency & Duplicate Prevention');

await test('Retrying photo submission and mobile chat with the same client_submission_id returns the existing Passport without duplication', async () => {
  const origIntel = geoscienceIntelligenceService.analyzeIntelligence;
  let aiCallCount = 0;
  (geoscienceIntelligenceService as any).analyzeIntelligence = async (params: any) => {
    aiCallCount += 1;
    return mockBasaltIntel()(params);
  };

  const viewer: Viewer = {
    userId: 'field-repair-user-e1',
    publicUserId: 'ET-USR-REPAIR-E1',
    displayName: 'Retry Tester',
    role: 'user',
  };
  const clientSubId = `retry_obs_${Date.now()}`;

  try {
    const first = await photoSubmissionService.submitObservation(
      {
        content_base64: VALID_PNG_BASE64,
        mime_type: 'image/png',
        client_submission_id: clientSubId,
        supporting_media: [
          { content_base64: VALID_JPEG_BASE64, mime_type: 'image/jpeg', role: 'scale', caption: 'Scale angle' },
        ],
      },
      viewer,
      '10.0.4.1'
    );

    const second = await photoSubmissionService.submitObservation(
      {
        content_base64: VALID_PNG_BASE64,
        mime_type: 'image/png',
        client_submission_id: clientSubId,
        supporting_media: [
          { content_base64: VALID_JPEG_BASE64, mime_type: 'image/jpeg', role: 'scale', caption: 'Scale angle' },
        ],
      },
      viewer,
      '10.0.4.1'
    );

    assert.equal(second.passport_id, first.passport_id);
    assert.equal(second.observation_id, first.observation_id);
    assert.equal(aiCallCount, 1, 'duplicate retry must not re-invoke GeoAI');
    const mediaRows = await communityPostRepository.listMedia(first.observation_id);
    assert.equal(mediaRows.length, 2, 'retry must not insert duplicate supporting media');

    // Mobile chat pin confirmation idempotency
    const chatSubId = `chat_retry_${Date.now()}`;
    const chatFirst = await mobileChatService.processChatMessage(
      {
        image_base64: VALID_PNG_BASE64,
        mime_type: 'image/png',
        client_submission_id: chatSubId,
        location: { district: 'Huye', location_origin: 'district_only' },
        preferred_privacy: 'pin_district',
      },
      viewer,
      '10.0.4.2'
    );
    const chatSecond = await mobileChatService.processChatMessage(
      {
        image_base64: VALID_PNG_BASE64,
        mime_type: 'image/png',
        client_submission_id: chatSubId,
        location: { district: 'Huye', location_origin: 'district_only' },
        preferred_privacy: 'pin_district',
      },
      viewer,
      '10.0.4.2'
    );
    assert.equal(chatFirst.pending_passport_id, chatSecond.pending_passport_id);
    assert.equal(chatFirst.receipt?.passport_id, chatSecond.receipt?.passport_id);
    assert.equal(chatSecond.receipt?.privacy_status, 'public');
    assert.equal(chatSecond.receipt?.location_precision, 'district');
  } finally {
    geoscienceIntelligenceService.analyzeIntelligence = origIntel;
  }
});

await test('Duplicate attachment upload with same client_attachment_id is idempotent', async () => {
  const origIntel = geoscienceIntelligenceService.analyzeIntelligence;
  (geoscienceIntelligenceService as any).analyzeIntelligence = mockBasaltIntel();

  const viewer: Viewer = {
    userId: 'field-repair-user-e2',
    publicUserId: 'ET-USR-REPAIR-E2',
    displayName: 'Attachment Retry',
    role: 'user',
  };
  const pdf = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF').toString('base64');

  try {
    const obs = await photoSubmissionService.submitObservation(
      { content_base64: VALID_PNG_BASE64, mime_type: 'image/png' },
      viewer,
      '10.0.4.3'
    );
    const clientAttId = `att_${Date.now()}`;
    const first = await communityPostService.addAttachment(
      obs.passport_id,
      { userId: viewer.userId, publicUserId: viewer.publicUserId, displayName: viewer.displayName },
      {
        filename: 'notes.pdf',
        mime_type: 'application/pdf',
        content_base64: pdf,
        client_attachment_id: clientAttId,
      }
    );
    const second = await communityPostService.addAttachment(
      obs.passport_id,
      { userId: viewer.userId, publicUserId: viewer.publicUserId, displayName: viewer.displayName },
      {
        filename: 'notes.pdf',
        mime_type: 'application/pdf',
        content_base64: pdf,
        client_attachment_id: clientAttId,
      }
    );
    assert.equal(first.attachment_id, second.attachment_id);
  } finally {
    geoscienceIntelligenceService.analyzeIntelligence = origIntel;
  }
});

// =============================================================================
// F. Owner Field-Details Editing, Migration Safety & Frontend Wiring
// =============================================================================
section('F. Owner Editing, Migration Safety & Frontend Wiring');

await test('Owner can edit all 8 field_details fields on an existing observation via communityPostService.updatePost', async () => {
  const origIntel = geoscienceIntelligenceService.analyzeIntelligence;
  (geoscienceIntelligenceService as any).analyzeIntelligence = mockBasaltIntel();

  const owner: Viewer = {
    userId: 'field-repair-user-f1',
    publicUserId: 'ET-USR-REPAIR-F1',
    displayName: 'Owner Editor',
    role: 'user',
  };

  try {
    const created = await photoSubmissionService.submitObservation(
      { content_base64: VALID_PNG_BASE64, mime_type: 'image/png', is_public: true },
      owner,
      '10.0.5.1'
    );

    const updated = await communityPostService.updatePost(
      created.passport_id,
      { userId: owner.userId, publicUserId: owner.publicUserId, displayName: owner.displayName },
      {
        user_feature_category: 'geological_structure',
        specimen_context: 'in_situ_outcrop',
        has_scale_reference: true,
        has_fresh_surface: false,
        observation_date: '2026-05-14',
        geological_surroundings: 'Steep hillside exposure',
        preliminary_interpretation: 'Possible folded foliation',
        additional_notes: 'Strike ~045 deg',
      }
    );

    assert.equal(updated.field_details?.user_feature_category, 'geological_structure');
    assert.equal(updated.field_details?.specimen_context, 'in_situ_outcrop');
    assert.equal(updated.field_details?.has_scale_reference, true);
    assert.equal(updated.field_details?.has_fresh_surface, false);
    assert.equal(updated.field_details?.observation_date, '2026-05-14');
    assert.equal(updated.field_details?.geological_surroundings, 'Steep hillside exposure');
    assert.equal(updated.field_details?.preliminary_interpretation, 'Possible folded foliation');
    assert.equal(updated.field_details?.additional_notes, 'Strike ~045 deg');

    // Also synced to in-memory public observation listing
    const pubDetail = await publicObservationRepository.findPublicObservationByPassport(created.passport_id);
    assert.equal(pubDetail?.field_details?.specimen_context, 'in_situ_outcrop');
  } finally {
    geoscienceIntelligenceService.analyzeIntelligence = origIntel;
  }
});

await test('Migration 059 defines required columns cleanly and omits the forbidden column identifier', () => {
  const sql = read('supabase/migrations/059_field_observation_metadata.sql');
  assert.equal(/\bintelligence\b/i.test(sql), false, 'migration 059 must contain zero occurrences of intelligence');
  for (const col of [
    'user_feature_category',
    'specimen_context',
    'has_scale_reference',
    'has_fresh_surface',
    'observation_date',
    'geological_surroundings',
    'preliminary_interpretation',
    'additional_notes',
    'client_submission_id',
    'ai_analysis_status',
    'location_origin',
    'client_attachment_id',
  ]) {
    assert.ok(sql.includes(col), `migration 059 must include ${col}`);
  }
  assert.ok(sql.includes('CREATE OR REPLACE VIEW public.public_observations'));
});

await test('Web and Mobile submission modals, Passports, and Offline queues wire structured Field Details, Receipts, and Retry safely', () => {
  const webModal = read('web/src/components/WebFieldSubmissionModal.tsx');
  const webSideCard = read('web/src/components/ObservationSideCard.tsx');
  const webPassport = read('web/src/components/GeosciencePassportModal.tsx');
  const mobileSubmit = read('mobile/app/submit.tsx');
  const mobileSheet = read('mobile/src/components/ObservationSheet.tsx');
  const mobilePassport = read('mobile/src/components/PassportContent.tsx');
  const mobileSync = read('mobile/src/services/offlineSync.ts');

  for (const [label, src] of [
    ['WebFieldSubmissionModal', webModal],
    ['Mobile submit', mobileSubmit],
  ] as const) {
    assert.match(src, /Field Details/, `${label} must include Field Details card`);
    assert.match(src, /Review & Confirm/, `${label} must include Review & Confirm step`);
    assert.match(src, /Submission Receipt/, `${label} must render Submission Receipt`);
    assert.match(src, /Retry Saved Draft/, `${label} must provide Retry Saved Draft on failure`);
    assert.match(src, /allow_insufficient_evidence/, `${label} must forward allow_insufficient_evidence`);
  }

  for (const [label, src] of [
    ['Web ObservationSideCard', webSideCard],
    ['Mobile ObservationSheet', mobileSheet],
  ] as const) {
    assert.match(src, /Contributor-reported field details/, `${label} must separate contributor field details`);
    assert.match(src, /PRECISION_LABELS/, `${label} must expose precision labels`);
    assert.match(src, /insufficient_evidence/, `${label} must handle insufficient_evidence state`);
  }

  for (const [label, src] of [
    ['Web GeosciencePassportModal', webPassport],
    ['Mobile PassportContent', mobilePassport],
  ] as const) {
    assert.match(src, /Contributor-reported field details/, `${label} must separate contributor field details`);
    assert.match(src, /formatPrivacyPolicyNotice/, `${label} must render precision-accurate privacy policy`);
    assert.match(src, /insufficient_evidence/, `${label} must handle insufficient_evidence state`);
  }

  const mobileQueue = read('mobile/src/services/offlineQueue.ts');
  assert.doesNotMatch(
    mobileSync,
    /await removeOfflineSubmission\(entry\.id\);\s*continue;/,
    'mobile offline sync must mark terminal failures failed instead of silently deleting queued submissions'
  );
  assert.match(mobileSync, /recordOfflineSubmissionFailure\(item\.id, message, true\)/);
  assert.match(mobileQueue, /status: terminal \? 'failed' : 'pending'/);

  // Confirm observation repository findByClientSubmissionId is present
  assert.equal(typeof observationRepository.findByClientSubmissionId, 'function');
});

console.log(`\n${'='.repeat(72)}`);
console.log('Field Observation Submission Repair Suite');
console.log(`  ${passed} passed, ${failed} failed`);
console.log('='.repeat(72));

if (failed > 0) {
  process.exit(1);
}
