import type {
  CompassMeasurementData,
  DrillholeData,
  FieldToolProject,
  FieldToolRecord,
  GroundConditionData,
  RockMassData,
  UndergroundMappingData,
} from '../types/field-tools.types.js';

/**
 * Pure geological mathematical calculations, stereonet projections,
 * Bieniawski (1989) RMR scoring, Barton Q estimation, and export formatters.
 * Free of browser, DOM, or React Native runtime dependencies.
 */

export function calculatePlanePole(
  strike: number,
  dip: number,
  dipDirection?: number | null
): { poleTrend: number; polePlunge: number } {
  const normStrike = ((strike % 360) + 360) % 360;
  const normDip = Math.max(0, Math.min(90, dip));
  const computedDipDir =
    dipDirection != null
      ? ((dipDirection % 360) + 360) % 360
      : (normStrike + 90) % 360;

  const poleTrend = (computedDipDir + 180) % 360;
  const polePlunge = 90 - normDip;
  return { poleTrend, polePlunge };
}

/**
 * Equal-Area (Schmidt) Lower Hemisphere Projection
 * Returns normalized (x, y) where x is right, y is up, and radius <= 1.
 */
export function projectToSchmidt(trendDeg: number, plungeDeg: number): { x: number; y: number } {
  const trendRad = (((trendDeg % 360) + 360) % 360 * Math.PI) / 180;
  const plungeRad = (Math.max(0, Math.min(90, plungeDeg)) * Math.PI) / 180;
  const r = Math.SQRT2 * Math.sin((Math.PI / 2 - plungeRad) / 2);
  const x = r * Math.sin(trendRad);
  const y = r * Math.cos(trendRad);
  return { x, y };
}

/**
 * Equal-Angle (Wulff) Lower Hemisphere Projection
 * Returns normalized (x, y) where x is right, y is up, and radius <= 1.
 */
export function projectToWulff(trendDeg: number, plungeDeg: number): { x: number; y: number } {
  const trendRad = (((trendDeg % 360) + 360) % 360 * Math.PI) / 180;
  const plungeRad = (Math.max(0, Math.min(90, plungeDeg)) * Math.PI) / 180;
  const r = Math.tan((Math.PI / 2 - plungeRad) / 2);
  const x = r * Math.sin(trendRad);
  const y = r * Math.cos(trendRad);
  return { x, y };
}

/**
 * Generates points along the great circle of a plane on a stereonet (lower hemisphere).
 */
export function generateGreatCirclePoints(
  strike: number,
  dip: number,
  dipDirection?: number | null,
  projection: 'equal_area_schmidt' | 'equal_angle_wulff' = 'equal_area_schmidt',
  numPoints = 60
): Array<{ x: number; y: number }> {
  const points: Array<{ x: number; y: number }> = [];
  const sRad = (((strike % 360) + 360) % 360 * Math.PI) / 180;
  const dRad = (Math.max(0, Math.min(90, dip)) * Math.PI) / 180;

  for (let i = 0; i <= numPoints; i++) {
    const pitch = (i / numPoints) * Math.PI; // 0 to 180 deg
    const sinPlunge = Math.sin(dRad) * Math.sin(pitch);
    const plunge = Math.asin(Math.max(0, Math.min(1, sinPlunge)));
    const plungeDeg = (plunge * 180) / Math.PI;

    const deltaTrend = Math.atan2(Math.cos(dRad) * Math.sin(pitch), Math.cos(pitch));
    const trendRad = sRad + deltaTrend;
    const trendDeg = ((trendRad * 180) / Math.PI + 360) % 360;

    const pt =
      projection === 'equal_angle_wulff'
        ? projectToWulff(trendDeg, plungeDeg)
        : projectToSchmidt(trendDeg, plungeDeg);
    points.push(pt);
  }

  return points;
}

/**
 * Bieniawski (1989) RMR Basic calculation
 */
export function calculateRMRBasic(data: Partial<RockMassData>): { rmr: number; rockClass: string } {
  let score = 0;

  const ucsMap: Record<string, number> = {
    R0: 1,
    R1: 2,
    R2: 4,
    R3: 7,
    R4: 12,
    R5: 15,
    R6: 15,
  };
  score += ucsMap[data.ucs_strength || 'R3'] ?? 7;

  const rqd = Math.max(0, Math.min(100, data.rqd_percent ?? 50));
  if (rqd >= 90) score += 20;
  else if (rqd >= 75) score += 17;
  else if (rqd >= 50) score += 13;
  else if (rqd >= 25) score += 8;
  else score += 3;

  const spacing = Math.max(0.01, data.discontinuity_spacing_m ?? 0.3);
  if (spacing > 2.0) score += 20;
  else if (spacing >= 0.6) score += 15;
  else if (spacing >= 0.2) score += 10;
  else if (spacing >= 0.06) score += 8;
  else score += 5;

  let conditionScore = 0;
  if (data.roughness === 'rough') conditionScore += 5;
  else if (data.roughness === 'undulating') conditionScore += 4;
  else if (data.roughness === 'smooth') conditionScore += 2;

  const aperture = data.aperture_mm ?? 1.0;
  if (aperture <= 0.1) conditionScore += 5;
  else if (aperture <= 1.0) conditionScore += 4;
  else if (aperture <= 5.0) conditionScore += 1;

  if (data.weathering === 'unweathered') conditionScore += 6;
  else if (data.weathering === 'slightly') conditionScore += 5;
  else if (data.weathering === 'moderately') conditionScore += 3;
  else if (data.weathering === 'highly') conditionScore += 1;

  if (data.infilling === 'none') conditionScore += 6;
  else if (data.infilling === 'hard') conditionScore += 3;

  score += Math.min(30, conditionScore);

  const gwMap: Record<string, number> = {
    dry: 15,
    damp: 10,
    wet: 7,
    dripping: 4,
    flowing: 0,
  };
  score += gwMap[data.groundwater || 'dry'] ?? 10;

  const rmr = Math.min(100, Math.max(0, score));

  let rockClass = 'Class III — Fair Rock';
  if (rmr >= 81) rockClass = 'Class I — Very Good Rock';
  else if (rmr >= 61) rockClass = 'Class II — Good Rock';
  else if (rmr >= 41) rockClass = 'Class III — Fair Rock';
  else if (rmr >= 21) rockClass = 'Class IV — Poor Rock';
  else rockClass = 'Class V — Very Poor Rock';

  return { rmr, rockClass };
}

/**
 * Barton Q-system field estimator
 */
export function calculateQEstimate(data: Partial<RockMassData>): number {
  const rqd = Math.max(10, Math.min(100, data.rqd_percent ?? 50));
  const jn = 9;
  let jr = 2;
  if (data.roughness === 'rough') jr = 3;
  else if (data.roughness === 'slickensided') jr = 0.5;

  let ja = 2;
  if (data.infilling === 'soft') ja = 4;
  else if (data.infilling === 'none') ja = 1;

  let jw = 1.0;
  if (data.groundwater === 'wet') jw = 0.66;
  else if (data.groundwater === 'flowing') jw = 0.33;

  const srf = 2.5;

  const q = (rqd / jn) * (jr / ja) * (jw / srf);
  return Math.round(q * 100) / 100;
}

/**
 * Export project data to structured CSV
 */
export function exportProjectToCsv(project: FieldToolProject, records: FieldToolRecord[]): string {
  const lines: string[] = [];

  lines.push('=== EARTH TALK FIELD REPORT ===');
  lines.push(`Project Name,"${(project.name || '').replace(/"/g, '""')}"`);
  lines.push(`Project Type,${project.project_type}`);
  lines.push(`Location,"${(project.location_name || '').replace(/"/g, '""')}"`);
  lines.push(`Units,${project.units}`);
  lines.push(`Export Timestamp,${new Date().toISOString()}`);
  lines.push('');

  // 1. Compass measurements
  const compassRecords = records.filter((r) => r.record_type === 'compass_measurement');
  if (compassRecords.length > 0) {
    lines.push('=== COMPASS & STRUCTURAL MEASUREMENTS ===');
    lines.push('ID,Type,Strike_deg,Dip_deg,DipDirection_deg,Method,Location,Notes,Timestamp');
    for (const r of compassRecords) {
      const d = r.data as CompassMeasurementData;
      lines.push(
        [
          r.id,
          d.measurement_type || 'plane',
          d.strike,
          d.dip,
          d.dip_direction ?? '',
          d.measurement_method || 'manual',
          `"${(d.location_name || '').replace(/"/g, '""')}"`,
          `"${(d.notes || '').replace(/"/g, '""')}"`,
          r.created_at,
        ].join(',')
      );
    }
    lines.push('');
  }

  // 2. Rock mass
  const rockMassRecords = records.filter((r) => r.record_type === 'rock_mass');
  if (rockMassRecords.length > 0) {
    lines.push('=== ROCK MASS CHARACTERIZATION ===');
    lines.push(
      'ID,Lithology,Strength,DiscontinuitySpacing_m,Roughness,Aperture_mm,Infilling,Weathering,Groundwater,RQD_pct,RMR_Basic,RockClass,Location,Timestamp'
    );
    for (const r of rockMassRecords) {
      const d = r.data as RockMassData;
      lines.push(
        [
          r.id,
          `"${(d.lithology || '').replace(/"/g, '""')}"`,
          d.ucs_strength || '',
          d.discontinuity_spacing_m ?? '',
          d.roughness || '',
          d.aperture_mm ?? '',
          d.infilling || '',
          d.weathering || '',
          d.groundwater || '',
          d.rqd_percent ?? '',
          d.calculated_rmr ?? '',
          `"${(d.rock_mass_class || '').replace(/"/g, '""')}"`,
          `"${(d.station_or_location || '').replace(/"/g, '""')}"`,
          r.created_at,
        ].join(',')
      );
    }
    lines.push('');
  }

  // 3. Drillhole logs
  const drillholeRecords = records.filter((r) => r.record_type === 'drillhole');
  if (drillholeRecords.length > 0) {
    lines.push('=== DRILLHOLE INTERVALS ===');
    lines.push('DrillholeID,HoleType,From_m,To_m,Lithology,Recovery_pct,RQD_pct,SampleID,Notes');
    for (const r of drillholeRecords) {
      const d = r.data as DrillholeData;
      for (const int of d.intervals || []) {
        lines.push(
          [
            d.drillhole_id,
            d.hole_type,
            int.from_depth,
            int.to_depth,
            `"${(int.lithology || '').replace(/"/g, '""')}"`,
            int.recovery_percent ?? '',
            int.rqd_percent ?? '',
            int.sample_id || '',
            `"${(int.notes || '').replace(/"/g, '""')}"`,
          ].join(',')
        );
      }
    }
    lines.push('');
  }

  // 4. Ground conditions
  const groundRecords = records.filter((r) => r.record_type === 'ground_condition');
  if (groundRecords.length > 0) {
    lines.push('=== GROUND CONDITIONS ===');
    lines.push('ID,Category,Severity,Status,Location,Description,FollowUpNotes,Timestamp');
    for (const r of groundRecords) {
      const d = r.data as GroundConditionData;
      lines.push(
        [
          r.id,
          d.category || '',
          d.severity || '',
          d.status || '',
          `"${(d.site_location || '').replace(/"/g, '""')}"`,
          `"${(d.description || '').replace(/"/g, '""')}"`,
          `"${(d.follow_up_notes || '').replace(/"/g, '""')}"`,
          r.created_at,
        ].join(',')
      );
    }
    lines.push('');
  }

  return lines.join('\n');
}

/**
 * Generate formatted HTML report
 */
export function generateProjectHtmlReport(project: FieldToolProject, records: FieldToolRecord[]): string {
  const escapeHtml = (str: string) =>
    (str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const compassRecords = records.filter((r) => r.record_type === 'compass_measurement');
  const rockMassRecords = records.filter((r) => r.record_type === 'rock_mass');
  const drillholeRecords = records.filter((r) => r.record_type === 'drillhole');
  const groundRecords = records.filter((r) => r.record_type === 'ground_condition');

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(project.name)} — Field Report</title>
  <style>
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; line-height: 1.5; color: #1f1f1f; margin: 24px; }
    h1 { font-size: 24px; color: #0b57d0; margin-bottom: 4px; }
    .subtitle { font-size: 14px; color: #5e5e5e; margin-bottom: 20px; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 24px; font-size: 13px; }
    th, td { border: 1px solid #e0e0e0; padding: 8px 10px; text-align: left; }
    th { background: #f8f9fa; font-weight: 600; }
    .tag { display: inline-block; padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 600; }
    .tag-good { background: #e6f4ea; color: #188038; }
    .tag-med { background: #fef7e0; color: #b06000; }
    .tag-high { background: #fce8e6; color: #c5221f; }
    .disclaimer { margin-top: 32px; padding: 14px; border-left: 4px solid #f9ab00; background: #fff8e1; font-size: 12px; color: #5f6368; }
  </style>
</head>
<body>
  <h1>${escapeHtml(project.name)}</h1>
  <div class="subtitle">
    <strong>Earth Talk Mining &amp; Geological Field Tools</strong> | Project Type: ${escapeHtml(project.project_type)} | Location: ${escapeHtml(project.location_name || 'Unspecified')}
  </div>

  ${
    compassRecords.length > 0
      ? `<h2>1. Structural Orientations (Compass Clinometer)</h2>
  <table>
    <thead>
      <tr>
        <th>Type</th>
        <th>Strike</th>
        <th>Dip</th>
        <th>Dip Dir</th>
        <th>Method</th>
        <th>Location</th>
        <th>Notes</th>
      </tr>
    </thead>
    <tbody>
      ${compassRecords
        .map((r) => {
          const d = r.data as CompassMeasurementData;
          return `<tr>
          <td><strong>${escapeHtml(d.measurement_type)}</strong></td>
          <td>${d.strike}°</td>
          <td>${d.dip}°</td>
          <td>${d.dip_direction}°</td>
          <td>${d.measurement_method}</td>
          <td>${escapeHtml(d.location_name || '-')}</td>
          <td>${escapeHtml(d.notes || '-')}</td>
        </tr>`;
        })
        .join('')}
    </tbody>
  </table>`
      : ''
  }

  ${
    rockMassRecords.length > 0
      ? `<h2>2. Rock Mass Characterization (RMR & Q-System)</h2>
  <table>
    <thead>
      <tr>
        <th>Location / Station</th>
        <th>Lithology</th>
        <th>Strength</th>
        <th>Spacing</th>
        <th>RQD</th>
        <th>RMR Basic</th>
        <th>Rock Class</th>
      </tr>
    </thead>
    <tbody>
      ${rockMassRecords
        .map((r) => {
          const d = r.data as RockMassData;
          return `<tr>
          <td>${escapeHtml(d.station_or_location || '-')}</td>
          <td><strong>${escapeHtml(d.lithology)}</strong></td>
          <td>${d.ucs_strength}</td>
          <td>${d.discontinuity_spacing_m} m</td>
          <td>${d.rqd_percent}%</td>
          <td><strong>${d.calculated_rmr ?? '-'}</strong></td>
          <td><span class="tag tag-good">${escapeHtml(d.rock_mass_class || '-')}</span></td>
        </tr>`;
        })
        .join('')}
    </tbody>
  </table>`
      : ''
  }

  ${
    groundRecords.length > 0
      ? `<h2>3. Ground Condition &amp; Geotechnical Observations</h2>
  <table>
    <thead>
      <tr>
        <th>Location</th>
        <th>Category</th>
        <th>Severity</th>
        <th>Status</th>
        <th>Description</th>
        <th>Follow-up Notes</th>
      </tr>
    </thead>
    <tbody>
      ${groundRecords
        .map((r) => {
          const d = r.data as GroundConditionData;
          const sevClass =
            d.severity === 'critical' || d.severity === 'high'
              ? 'tag-high'
              : d.severity === 'medium'
                ? 'tag-med'
                : 'tag-good';
          return `<tr>
          <td>${escapeHtml(d.site_location || '-')}</td>
          <td>${escapeHtml(d.category)}</td>
          <td><span class="tag ${sevClass}">${d.severity}</span></td>
          <td>${d.status}</td>
          <td>${escapeHtml(d.description)}</td>
          <td>${escapeHtml(d.follow_up_notes || '-')}</td>
        </tr>`;
        })
        .join('')}
    </tbody>
  </table>`
      : ''
  }

  ${
    drillholeRecords.length > 0
      ? `<h2>4. Drillhole &amp; Core Intervals</h2>
  <table>
    <thead>
      <tr>
        <th>Drillhole ID</th>
        <th>Type</th>
        <th>From - To</th>
        <th>Lithology</th>
        <th>Recovery</th>
        <th>RQD</th>
        <th>Sample ID</th>
      </tr>
    </thead>
    <tbody>
      ${drillholeRecords
        .map((r) => {
          const d = r.data as DrillholeData;
          return (d.intervals || [])
            .map(
              (int) => `<tr>
            <td><strong>${escapeHtml(d.drillhole_id)}</strong></td>
            <td>${d.hole_type}</td>
            <td>${int.from_depth} - ${int.to_depth} m</td>
            <td>${escapeHtml(int.lithology)}</td>
            <td>${int.recovery_percent}%</td>
            <td>${int.rqd_percent}%</td>
            <td>${escapeHtml(int.sample_id || '-')}</td>
          </tr>`
            )
            .join('');
        })
        .join('')}
    </tbody>
  </table>`
      : ''
  }

  <div class="disclaimer">
    <strong>Scientific &amp; Geotechnical Notice:</strong> All values, orientations, and rock mass ratings generated herein are field estimates recorded by the user. They do not constitute official certified engineering designs or mine safety inspections. Professional geological and geotechnical engineering verification is required before operational implementation.
  </div>
</body>
</html>`;
}
