-- Migration 059: Structured field observation metadata, location origin, analysis status, and idempotency keys.
-- Backward-compatible additive columns and public_observations view extension.

ALTER TABLE public.observations
  ADD COLUMN IF NOT EXISTS user_feature_category text NULL,
  ADD COLUMN IF NOT EXISTS specimen_context text NULL,
  ADD COLUMN IF NOT EXISTS has_scale_reference boolean NULL,
  ADD COLUMN IF NOT EXISTS has_fresh_surface boolean NULL,
  ADD COLUMN IF NOT EXISTS observation_date text NULL,
  ADD COLUMN IF NOT EXISTS geological_surroundings text NULL,
  ADD COLUMN IF NOT EXISTS preliminary_interpretation text NULL,
  ADD COLUMN IF NOT EXISTS additional_notes text NULL,
  ADD COLUMN IF NOT EXISTS client_submission_id text NULL,
  ADD COLUMN IF NOT EXISTS ai_analysis_status text NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'observations_specimen_context_check'
      AND conrelid = 'public.observations'::regclass
  ) THEN
    ALTER TABLE public.observations
      ADD CONSTRAINT observations_specimen_context_check
      CHECK (
        specimen_context IS NULL OR specimen_context IN (
          'in_situ_outcrop',
          'road_cut_exposure',
          'loose_float_talus',
          'stream_cobble',
          'quarry_mine',
          'hand_sample_core',
          'other',
          'not_sure'
        )
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'observations_ai_analysis_status_check'
      AND conrelid = 'public.observations'::regclass
  ) THEN
    ALTER TABLE public.observations
      ADD CONSTRAINT observations_ai_analysis_status_check
      CHECK (
        ai_analysis_status IS NULL OR ai_analysis_status IN (
          'completed',
          'insufficient_evidence',
          'pending',
          'failed'
        )
      );
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS observations_client_submission_id_uidx
  ON public.observations (client_submission_id)
  WHERE client_submission_id IS NOT NULL;

ALTER TABLE public.observation_locations
  ADD COLUMN IF NOT EXISTS location_origin text NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'observation_locations_location_origin_check'
      AND conrelid = 'public.observation_locations'::regclass
  ) THEN
    ALTER TABLE public.observation_locations
      ADD CONSTRAINT observation_locations_location_origin_check
      CHECK (
        location_origin IS NULL OR location_origin IN (
          'photo_exif',
          'live_gps',
          'manual_map',
          'district_only'
        )
      );
  END IF;
END $$;

ALTER TABLE public.observation_attachments
  ADD COLUMN IF NOT EXISTS client_attachment_id text NULL;

CREATE UNIQUE INDEX IF NOT EXISTS observation_attachments_client_attachment_id_uidx
  ON public.observation_attachments (observation_id, client_attachment_id)
  WHERE client_attachment_id IS NOT NULL;

-- Recreate public_observations preserving all 52 columns from migration 036 in exact order,
-- appending contributor field-details columns, location_origin, and ai_analysis_status.
CREATE OR REPLACE VIEW public.public_observations AS
SELECT
  o.id AS observation_id,
  o.passport_id,
  o.site_id,
  o.primary_classification,
  o.possible_name,
  o.confidence,
  o.confidence_score,
  o.verification_status,
  o.evidence_state,
  o.observed_features,
  o.reasoning,
  o.limitations,
  o.recommended_next_steps,
  o.safety_note,
  o.data_quality_status,
  o.created_at,
  o.published_at,
  l.district,
  l.public_location_precision,
  CASE
    WHEN l.public_location_precision = 'exact' THEN l.latitude
    ELSE NULL
  END AS public_latitude,
  CASE
    WHEN l.public_location_precision = 'exact' THEN l.longitude
    ELSE NULL
  END AS public_longitude,
  CASE
    WHEN l.public_location_precision = 'exact' THEN l.geom
    ELSE NULL
  END AS public_geom,
  COALESCE(inv.investigation_count, 0) AS investigation_count,
  COALESCE(inv.question_count, 0)      AS question_count,
  COALESCE(vt.vote_total, 0)           AS community_vote_count,
  COALESCE(vt.vote_top_option, '')     AS community_vote_top_option,
  COALESCE(vt.vote_top_count, 0)       AS community_vote_top_count,
  COALESCE(ev.evidence_total, 0)       AS community_evidence_count,
  COALESCE(site.site_code, '')         AS site_code,
  COALESCE(site.title, '')             AS site_title,
  COALESCE(o.observation_category, 'unknown')       AS observation_category,
  COALESCE(o.observation_subcategory, 'unknown')    AS observation_subcategory,
  o.observation_type,
  o.primary_interpretation,
  o.geological_context,
  o.diagnostic_features,
  o.community_status,
  o.possible_alternatives,
  o.uncertainties,
  o.questions_for_user,
  o.evidence_state_reason,
  l.sector,
  COALESCE(inv.research_opportunity_count, 0) AS research_opportunity_count,
  COALESCE(ab.usage_media_total, 0)   AS media_count,
  COALESCE(md.media_total, 0)          AS public_media_count,
  COALESCE(site.is_research_opportunity, false) AS is_research_opportunity,
  o.post_title,
  o.user_report,
  o.is_demo,
  CASE
    WHEN first_img.media_ref IS NOT NULL
      THEN '/api/posts/' || o.passport_id || '/media/' || first_img.media_ref
    ELSE NULL
  END AS primary_media_url,
  CASE
    WHEN l.public_location_precision = 'approximate' AND l.latitude IS NOT NULL
      THEN round(l.latitude::numeric, 2)::double precision
    ELSE NULL
  END AS approximate_latitude,
  CASE
    WHEN l.public_location_precision = 'approximate' AND l.longitude IS NOT NULL
      THEN round(l.longitude::numeric, 2)::double precision
    ELSE NULL
  END AS approximate_longitude,
  o.user_feature_category,
  o.specimen_context,
  o.has_scale_reference,
  o.has_fresh_surface,
  o.observation_date,
  o.geological_surroundings,
  o.preliminary_interpretation,
  o.additional_notes,
  l.location_origin,
  o.ai_analysis_status
FROM public.observations o
INNER JOIN public.observation_locations l ON o.id = l.observation_id
LEFT JOIN public.geological_sites site ON o.site_id = site.id
LEFT JOIN LATERAL (
  SELECT
    (SELECT COUNT(*) FROM public.community_investigations ci
      WHERE (ci.observation_id = o.id OR ci.site_id = o.site_id)
        AND ci.is_public = true) AS investigation_count,
    (SELECT COUNT(*) FROM public.community_investigations ci
      WHERE (ci.observation_id = o.id OR ci.site_id = o.site_id)
        AND ci.is_public = true
        AND ci.opportunity_basis IS NOT NULL) AS research_opportunity_count,
    (SELECT COUNT(*) FROM public.community_questions cq
      WHERE (cq.observation_id = o.id OR cq.site_id = o.site_id
         OR cq.investigation_id IN (
           SELECT ci2.id FROM public.community_investigations ci2
           WHERE (ci2.observation_id = o.id OR ci2.site_id = o.site_id)
             AND ci2.is_public = true
         ))
        AND cq.is_public = true) AS question_count
) inv ON TRUE
LEFT JOIN LATERAL (
  SELECT
    COUNT(*) AS vote_total,
    MAX(vote_count) AS vote_top_count,
    (ARRAY_AGG(option ORDER BY vote_count DESC, option ASC))[1] AS vote_top_option
  FROM (
    SELECT cv.option, COUNT(*) AS vote_count
    FROM public.community_votes cv
    WHERE cv.investigation_id IN (
      SELECT ci3.id FROM public.community_investigations ci3
      WHERE (ci3.observation_id = o.id OR ci3.site_id = o.site_id)
        AND ci3.is_public = true
    )
    GROUP BY cv.option
  ) tally
) vt ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS evidence_total
  FROM public.community_evidence ce
  WHERE (ce.observation_id = o.id
     OR ce.site_id = o.site_id
     OR ce.investigation_id IN (
       SELECT ci4.id FROM public.community_investigations ci4
       WHERE (ci4.observation_id = o.id OR ci4.site_id = o.site_id)
         AND ci4.is_public = true
     ))
     AND ce.moderation_status = 'visible'
) ev ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS usage_media_total
  FROM public.observation_media m
  WHERE m.observation_id = o.id
    AND m.moderation_status <> 'removed'
) ab ON TRUE
LEFT JOIN LATERAL (
  SELECT COUNT(*) AS media_total
  FROM public.public_observation_media pm
  WHERE pm.observation_id = o.id
) md ON TRUE
LEFT JOIN LATERAL (
  SELECT COALESCE(NULLIF(m2.source_media_id, ''), m2.id::text) AS media_ref
  FROM public.observation_media m2
  WHERE m2.observation_id = o.id
    AND m2.media_type = 'image'
    AND m2.is_public = true
    AND m2.moderation_status = 'visible'
    AND m2.visibility = 'public'
    AND (m2.storage_path IS NOT NULL OR m2.content_base64 IS NOT NULL)
  ORDER BY m2.sort_order ASC, m2.created_at ASC
  LIMIT 1
) first_img ON TRUE
WHERE o.status = 'completed'
  AND o.publication_status = 'public'
  AND o.is_demo = false
  AND o.verification_status <> 'rejected'
  AND o.evidence_state <> 'rejected'
  AND l.is_public = true;
