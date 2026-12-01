import { expect, test } from '@playwright/test';

test('web shell opens the chat-only submission surface with document attach', async ({ page }) => {
  await page.route('**/api/auth/session', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        user: {
          public_user_id: 'e2e-submitter-public',
          display_name: 'E2E Submitter',
          is_demo: false,
          email: 'e2e.submitter@gmail.com',
          avatar_url: null,
          is_whatsapp_linked: false,
          display_name_updated_at: null,
        },
      }),
    });
  });

  await page.goto('/');

  await expect(page).toHaveTitle(/Earth Talk/i);

  const submitButton = page.getByRole('button', { name: 'Submit Field Observation' }).first();
  await expect(submitButton).toBeVisible();
  await submitButton.click();

  const dialog = page.getByRole('dialog', { name: 'Submit Field Observation' });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/I handle the whole submission here/i);
  await expect(dialog).toContainText(/No other form or screen is needed/i);
  await expect(dialog).toContainText(/document files/i);

  await dialog.getByRole('button', { name: 'Attach photo, video clip, or location' }).click();
  await expect(dialog.getByText('File / PDF')).toBeVisible();
});

test('login copy hides the identity provider implementation details', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign in to Earth Talk' });

  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText(/Use your Google account to continue securely/i);
  await expect(dialog).toContainText(/Secure Google sign-in for Earth Talk/i);
  await expect(dialog).not.toContainText(/supabase/i);
});

test('mobile sites view exposes the explanation behind an info icon', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await page.getByRole('button', { name: 'Open sidebar', exact: true }).first().click();
  await page.getByRole('button', { name: 'Geoscience sites' }).click();
  await expect(
    page.getByRole('heading', { name: 'Posts without a published location' })
  ).toBeVisible();

  const infoButton = page.getByRole('button', { name: 'About this view' });
  await expect(infoButton).toBeVisible();
  await infoButton.click();

  await expect(page.getByRole('note')).toContainText(
    /Published field posts that have no public map coordinate/i
  );
});

test('mobile investigations action is icon-only with an accessible name', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');

  await page.getByRole('button', { name: 'Open sidebar', exact: true }).first().click();
  await page.getByRole('button', { name: 'Investigations' }).click();

  const button = page.getByRole('button', { name: 'Open investigation' });
  await expect(button).toBeVisible();
  await expect(button.locator('span')).toBeHidden();
});

const TINY_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

test('guided field submission supports photo tips, quality warning, Field Details, Review & Confirm, retry after failure, and Submission Receipt', async ({ page }) => {
  await page.route('**/api/auth/session', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        user: {
          public_user_id: 'e2e-field-submitter',
          display_name: 'Field Tester',
          is_demo: false,
          email: 'field.tester@gmail.com',
          avatar_url: null,
          is_whatsapp_linked: false,
          display_name_updated_at: null,
        },
      }),
    });
  });

  const capturedBodies: Array<Record<string, any>> = [];
  let chatCallCount = 0;

  await page.route('**/api/mobile/chat', async (route) => {
    chatCallCount += 1;
    const raw = route.request().postData() || '{}';
    const body = JSON.parse(raw) as Record<string, any>;
    capturedBodies.push(body);

    if (chatCallCount === 1) {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({
          error: { code: 'TEMPORARY_UNAVAILABLE', message: 'Temporary network interruption' },
        }),
      });
      return;
    }

    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        reply: '🪨 Preliminary reading recorded for your volcanic rock specimen.',
        type: 'draft_summary',
        pending_passport_id: 'RT-2026-E2E1',
        awaiting_pin_confirmation: false,
        questions_for_user: ['Was the sample attached to bedrock?'],
        suggested_actions: ['Attach supporting video', 'Make Private'],
        passport: {
          status: 'completed',
          passport_id: 'RT-2026-E2E1',
          category: 'rock',
          subcategory: 'igneous',
          primary_classification: 'igneous',
          possible_name: 'Basalt',
          confidence: 'moderate',
          confidence_score: 0.78,
          primary_interpretation: 'Possible vesicular basalt.',
          geological_context: null,
          observed_features: ['Dark fine-grained matrix'],
          diagnostic_features: ['Vesicles'],
          reasoning: 'Visual texture is consistent with basalt.',
          uncertainties: ['Fresh internal fracture unclear'],
          limitations: ['Visual assessment only'],
          recommended_next_steps: ['Add a closer daylight photo if possible.'],
          safety_note: 'Standard field caution.',
          evidence_state: 'ai_assisted',
          ai_analysis_status: 'completed',
          field_details: body.field_details ?? null,
          is_public: true,
          disclaimer: 'Preliminary educational observation only.',
        },
        receipt: {
          passport_id: 'RT-2026-E2E1',
          observation_status: 'saved',
          ai_analysis_status: 'completed',
          privacy_status: 'public',
          location_precision: 'approximate',
          location_origin: 'district_only',
          media_status: 'stored',
          media_count: 1,
          submitted_at: new Date().toISOString(),
          next_steps: ['Open the Geoscience Passport to review community questions.'],
        },
      }),
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Submit Field Observation' }).first().click();

  const dialog = page.getByRole('dialog', { name: 'Submit Field Observation' });
  await expect(dialog).toBeVisible();

  // Photo guidance toggle
  await dialog.getByRole('button', { name: /Photo tips/i }).click();
  await expect(dialog.getByText('Sharp focus & natural daylight')).toBeVisible();
  await expect(dialog.getByText('Include a scale reference')).toBeVisible();

  // Stage tiny primary image -> triggers non-blocking quality warning
  const fileInputs = dialog.locator('input[type="file"]');
  await fileInputs.nth(0).setInputFiles({
    name: 'outcrop-sample.png',
    mimeType: 'image/png',
    buffer: TINY_PNG_BUFFER,
  });

  await expect(dialog.getByRole('button', { name: 'Keep Photo Anyway' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Keep Photo Anyway' }).click();

  // Structured Field Details card is open inside the chat
  await expect(dialog.getByText(/Field Details \(optional/i)).toBeVisible();
  await dialog.getByLabel('Feature category').selectOption('volcanic_feature');
  await dialog.getByLabel('Sampling or observation context').selectOption('road_cut_exposure');
  await dialog.getByLabel('Scale object visible').selectOption('yes');
  await dialog.getByLabel('Fresh surface visible').selectOption('yes');
  await dialog.getByPlaceholder(/Geological surroundings/i).fill('Roadcut above volcanic ridge');
  await dialog.getByPlaceholder(/Your preliminary idea/i).fill('Possible vesicular basalt');
  await dialog.getByPlaceholder(/Additional field notes/i).fill('Dark porous rock with coin scale');

  // Attach District via Rwanda Place drawer
  await dialog.getByRole('button', { name: 'Attach photo, video clip, or location' }).click();
  await dialog.getByRole('button', { name: 'Rwanda Place' }).click();
  await dialog.getByLabel('Rwanda District').selectOption('Musanze');

  // Send -> triggers Review & Confirm step before dispatching network request
  await dialog.getByRole('button', { name: 'Send message' }).click();
  await expect(dialog.getByText('Review & Confirm Observation Submission')).toBeVisible();
  await expect(dialog.getByText(/Volcanic feature · Road-cut exposure/i)).toBeVisible();

  // First Confirm fails with 503 -> preserves draft and displays Retry Saved Draft button
  await dialog.getByRole('button', { name: 'Confirm & Submit' }).click();
  await expect(dialog.getByRole('button', { name: 'Retry Saved Draft' })).toBeVisible();
  await expect(dialog).toContainText(/saved as a draft/i);

  // Retry succeeds with exact same client_submission_id and renders Submission Receipt
  await dialog.getByRole('button', { name: 'Retry Saved Draft' }).click();
  await expect(dialog.getByText('Submission Receipt')).toBeVisible();
  await expect(dialog.getByText('RT-2026-E2E1').first()).toBeVisible();
  await expect(dialog.getByText('Preliminary complete')).toBeVisible();
  await expect(dialog.getByText('District / place name only')).toBeVisible();

  expect(capturedBodies.length).toBe(2);
  expect(capturedBodies[0]!.client_submission_id).toBeTruthy();
  expect(capturedBodies[0]!.client_submission_id).toBe(capturedBodies[1]!.client_submission_id);
  expect(capturedBodies[1]!.allow_insufficient_evidence).toBe(true);
  expect(capturedBodies[1]!.field_details).toMatchObject({
    user_feature_category: 'volcanic_feature',
    specimen_context: 'road_cut_exposure',
    has_scale_reference: true,
    has_fresh_surface: true,
    geological_surroundings: 'Roadcut above volcanic ridge',
    preliminary_interpretation: 'Possible vesicular basalt',
    additional_notes: 'Dark porous rock with coin scale',
  });
});

test('insufficient visual evidence observation saves honestly and surfaces guidance in Receipt', async ({ page }) => {
  await page.route('**/api/auth/session', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        authenticated: true,
        expires_at: new Date(Date.now() + 3_600_000).toISOString(),
        user: {
          public_user_id: 'e2e-insufficient-user',
          display_name: 'Blurry Tester',
          is_demo: false,
          email: 'blurry.tester@gmail.com',
          avatar_url: null,
          is_whatsapp_linked: false,
          display_name_updated_at: null,
        },
      }),
    });
  });

  await page.route('**/api/mobile/chat', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        reply: 'Saved as a private Geoscience Passport, but visual evidence was insufficient for a geological name.',
        type: 'draft_summary',
        pending_passport_id: 'RT-2026-INSUF',
        awaiting_pin_confirmation: true,
        suggested_actions: ['Attach sharper close-up', '🔒 Keep Private'],
        passport: {
          status: 'completed',
          passport_id: 'RT-2026-INSUF',
          category: 'insufficient_image',
          subcategory: 'unreadable_photo',
          primary_classification: 'insufficient_image',
          possible_name: null,
          confidence: 'insufficient',
          confidence_score: 0.1,
          primary_interpretation: 'Visual evidence in the attached photo is currently insufficient.',
          geological_context: null,
          observed_features: [],
          diagnostic_features: [],
          reasoning: 'Blurry frame.',
          uncertainties: ['Severe blur'],
          limitations: ['Motion blur obscures texture.'],
          recommended_next_steps: ['Add a sharp daylight close-up.'],
          safety_note: 'Standard field caution.',
          evidence_state: 'insufficient_evidence',
          ai_analysis_status: 'insufficient_evidence',
          is_public: false,
          disclaimer: 'Preliminary educational observation only.',
        },
        receipt: {
          passport_id: 'RT-2026-INSUF',
          observation_status: 'saved',
          ai_analysis_status: 'insufficient_evidence',
          privacy_status: 'private',
          location_precision: 'private',
          location_origin: null,
          media_status: 'stored',
          media_count: 1,
          submitted_at: new Date().toISOString(),
          next_steps: ['Attach a sharper daylight close-up with a coin or ruler for scale.'],
        },
      }),
    });
  });

  await page.goto('/');
  await page.getByRole('button', { name: 'Submit Field Observation' }).first().click();
  const dialog = page.getByRole('dialog', { name: 'Submit Field Observation' });
  await expect(dialog).toBeVisible();

  await dialog.locator('input[type="file"]').nth(0).setInputFiles({
    name: 'blurry.png',
    mimeType: 'image/png',
    buffer: TINY_PNG_BUFFER,
  });
  await dialog.getByRole('button', { name: 'Keep Photo Anyway' }).click();
  // Skip optional Field Details and submit directly via Review & Confirm
  await dialog.getByRole('button', { name: 'Skip' }).click();
  await dialog.getByRole('button', { name: 'Send message' }).click();
  await expect(dialog.getByText(/Skipped \(photo \+ GeoAI analysis only\)/i)).toBeVisible();
  await dialog.getByRole('button', { name: 'Confirm & Submit' }).click();

  await expect(dialog.getByText('Submission Receipt')).toBeVisible();
  await expect(dialog.getByText('Insufficient visual evidence')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Attach sharper close-up' })).toBeVisible();
});
