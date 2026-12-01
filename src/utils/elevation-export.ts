import type { ElevationSurvey, SurveyPoint } from '../types/elevation-survey.types.js';
import {
  computeSurveyStats,
  isVerticalExaggerationHigh,
  verifyLevelBookArithmetic,
} from './elevation-math.js';

function escapeXml(str: string): string {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportSurveyToCsv(survey: ElevationSurvey, points: SurveyPoint[]): string {
  const stats = computeSurveyStats(points);
  const lines: string[] = [];
  lines.push('=== EARTH TALK ELEVATION SURVEY REPORT ===');
  lines.push(`Survey Name,"${(survey.name || '').replace(/"/g, '""')}"`);
  lines.push(`Survey Type,${survey.survey_type}`);
  lines.push(`Height Datum,${survey.datum}`);
  lines.push(`Benchmark,"${(survey.benchmark_info || 'None').replace(/"/g, '""')}"`);
  lines.push(`Horizontal Scale,${survey.horizontal_scale}`);
  lines.push(`Vertical Scale,${survey.vertical_scale}`);
  lines.push(`Vertical Exaggeration,${survey.vertical_exaggeration}x`);
  lines.push(`Total Distance_m,${stats.totalDistanceMeters}`);
  lines.push(`Total Ascent_m,${stats.totalAscent}`);
  lines.push(`Total Descent_m,${stats.totalDescent}`);
  lines.push(`Export Timestamp,${new Date().toISOString()}`);
  lines.push('');

  const isLeveling = survey.survey_type === 'level_book';
  lines.push(
    isLeveling
      ? 'Station,PointName,Latitude,Longitude,BS_m,IS_m,FS_m,HI_m,RL_m,Rise_m,Fall_m,ChangePoint,Distance_m,CumulativeDist_m,Notes'
      : 'Station,PointName,Latitude,Longitude,Elevation_m,Source,Accuracy_m,Distance_m,CumulativeDist_m,RiseFall_m,Timestamp,Notes'
  );

  for (const p of points) {
    if (isLeveling) {
      const ld = p.leveling_data ?? {};
      lines.push(
        [
          p.station_number,
          `"${(p.point_name || '').replace(/"/g, '""')}"`,
          p.latitude,
          p.longitude,
          ld.backsight_m ?? '',
          ld.intermediatesight_m ?? '',
          ld.foresight_m ?? '',
          ld.height_of_instrument_m ?? '',
          ld.reduced_level_m ?? p.elevation ?? '',
          ld.rise_m ?? '',
          ld.fall_m ?? '',
          ld.is_change_point ? 'CP' : '',
          p.distance_from_prev_m,
          p.cumulative_distance_m,
          `"${(p.notes || '').replace(/"/g, '""')}"`,
        ].join(',')
      );
    } else {
      lines.push(
        [
          p.station_number,
          `"${(p.point_name || '').replace(/"/g, '""')}"`,
          p.latitude,
          p.longitude,
          p.elevation ?? 'UNAVAILABLE',
          p.source,
          p.accuracy_meters ?? '',
          p.distance_from_prev_m,
          p.cumulative_distance_m,
          p.rise_fall_m ?? '',
          p.timestamp,
          `"${(p.notes || '').replace(/"/g, '""')}"`,
        ].join(',')
      );
    }
  }

  return lines.join('\n');
}

export function exportSurveyToGpx(survey: ElevationSurvey, points: SurveyPoint[]): string {
  const waypoints = points
    .map(
      (p) => `  <wpt lat="${p.latitude}" lon="${p.longitude}">
${p.elevation != null ? `    <ele>${p.elevation}</ele>\n` : ''}    <name>${escapeXml(p.station_number)}: ${escapeXml(p.point_name || p.station_number)}</name>
    <desc>${escapeXml(p.notes || `Source: ${p.source}; Datum: ${survey.datum}`)}</desc>
    <time>${p.timestamp}</time>
  </wpt>`
    )
    .join('\n');

  const trkpts = points
    .map(
      (p) =>
        `      <trkpt lat="${p.latitude}" lon="${p.longitude}">${
          p.elevation != null ? `<ele>${p.elevation}</ele>` : ''
        }</trkpt>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Earth Talk Mobile Elevation Survey" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>${escapeXml(survey.name)}</name>
    <desc>${escapeXml(survey.description || '')} (Datum: ${escapeXml(survey.datum)})</desc>
    <time>${new Date().toISOString()}</time>
  </metadata>
${waypoints}
  <trk>
    <name>${escapeXml(survey.name)}</name>
    <trkseg>
${trkpts}
    </trkseg>
  </trk>
</gpx>`;
}

export function exportSurveyGeoJson(survey: ElevationSurvey, points: SurveyPoint[]): string {
  const features = points.map((p) => ({
    type: 'Feature',
    geometry: {
      type: 'Point',
      coordinates:
        p.elevation != null
          ? [p.longitude, p.latitude, p.elevation]
          : [p.longitude, p.latitude],
    },
    properties: {
      station: p.station_number,
      name: p.point_name,
      elevation_m: p.elevation,
      source: p.source,
      accuracy_meters: p.accuracy_meters ?? null,
      distance_from_prev_m: p.distance_from_prev_m,
      cumulative_distance_m: p.cumulative_distance_m,
      rise_fall_m: p.rise_fall_m ?? null,
      notes: p.notes,
      timestamp: p.timestamp,
    },
  }));

  const lineFeature = {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: points.map((p) =>
        p.elevation != null ? [p.longitude, p.latitude, p.elevation] : [p.longitude, p.latitude]
      ),
    },
    properties: {
      survey_name: survey.name,
      survey_type: survey.survey_type,
      datum: survey.datum,
      horizontal_scale: survey.horizontal_scale,
      vertical_scale: survey.vertical_scale,
      vertical_exaggeration: survey.vertical_exaggeration,
    },
  };

  return JSON.stringify(
    {
      type: 'FeatureCollection',
      features: points.length >= 2 ? [lineFeature, ...features] : features,
    },
    null,
    2
  );
}

/**
 * Generates a standalone scaled SVG terrain profile diagram preserving gridlines, axis scales,
 * datum, vertical exaggeration, station labels, and elevation values.
 */
export function generateElevationProfileSvg(
  survey: ElevationSurvey,
  points: SurveyPoint[],
  options?: { width?: number; height?: number }
): string {
  const width = options?.width ?? 900;
  const height = options?.height ?? 420;
  const padL = 70;
  const padR = 32;
  const padT = 46;
  const padB = 64;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  const validPoints = points.filter((p) => p.elevation != null && Number.isFinite(p.elevation));
  const stats = computeSurveyStats(points);

  const minDist = survey.plot_config?.min_distance_m ?? 0;
  const maxDist = Math.max(
    survey.plot_config?.max_distance_m ?? stats.totalDistanceMeters,
    minDist + 10
  );

  const rawMinEle = stats.minElevation ?? 0;
  const rawMaxEle = stats.maxElevation ?? 100;
  const spanEle = Math.max(rawMaxEle - rawMinEle, 5);
  const minEle = survey.plot_config?.min_elevation_m ?? Math.floor(rawMinEle - spanEle * 0.12);
  const maxEle = survey.plot_config?.max_elevation_m ?? Math.ceil(rawMaxEle + spanEle * 0.15);
  const eleRange = Math.max(maxEle - minEle, 1);
  const distRange = Math.max(maxDist - minDist, 1);

  const mapX = (d: number) => padL + ((d - minDist) / distRange) * plotW;
  const mapY = (e: number) => padT + plotH - ((e - minEle) / eleRange) * plotH;

  const yTicks = 5;
  const xTicks = 5;
  const gridLines: string[] = [];

  for (let i = 0; i <= yTicks; i++) {
    const val = minEle + (eleRange * i) / yTicks;
    const y = mapY(val);
    gridLines.push(
      `<line x1="${padL}" y1="${y.toFixed(1)}" x2="${width - padR}" y2="${y.toFixed(
        1
      )}" stroke="#cbd5e1" stroke-dasharray="3,3" stroke-width="1"/>`
    );
    gridLines.push(
      `<text x="${padL - 8}" y="${(y + 4).toFixed(
        1
      )}" text-anchor="end" font-size="11" fill="#475569" font-family="sans-serif">${val.toFixed(
        1
      )}m</text>`
    );
  }

  for (let i = 0; i <= xTicks; i++) {
    const val = minDist + (distRange * i) / xTicks;
    const x = mapX(val);
    gridLines.push(
      `<line x1="${x.toFixed(1)}" y1="${padT}" x2="${x.toFixed(1)}" y2="${
        padT + plotH
      }" stroke="#e2e8f0" stroke-dasharray="3,3" stroke-width="1"/>`
    );
    gridLines.push(
      `<text x="${x.toFixed(1)}" y="${
        padT + plotH + 18
      }" text-anchor="middle" font-size="11" fill="#475569" font-family="sans-serif">${Math.round(
        val
      )}m</text>`
    );
  }

  let polyPath = '';
  let fillPath = '';
  if (validPoints.length > 0) {
    const coords = validPoints.map((p) => ({
      x: mapX(p.cumulative_distance_m),
      y: mapY(p.elevation as number),
      p,
    }));
    polyPath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    const baseY = padT + plotH;
    fillPath = `${polyPath} L${coords[coords.length - 1].x.toFixed(1)},${baseY} L${coords[0].x.toFixed(
      1
    )},${baseY} Z`;
  }

  const markersSvg = points
    .map((p) => {
      const x = mapX(p.cumulative_distance_m);
      if (p.elevation == null) {
        return `<text x="${x.toFixed(1)}" y="${
          padT + plotH - 8
        }" text-anchor="middle" font-size="10" fill="#dc2626" font-family="sans-serif">${escapeXml(
          p.station_number
        )} (N/A)</text>`;
      }
      const y = mapY(p.elevation);
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(
        1
      )}" r="4.5" fill="#0b57d0" stroke="#ffffff" stroke-width="1.5"/>
<text x="${x.toFixed(1)}" y="${(y - 10).toFixed(
        1
      )}" text-anchor="middle" font-size="10" font-weight="bold" fill="#0f172a" font-family="sans-serif">${escapeXml(
        p.point_name || p.station_number
      )}</text>`;
    })
    .join('\n');

  const title = survey.plot_config?.profile_title || survey.name;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <rect width="${width}" height="${height}" fill="#ffffff"/>
  <text x="${padL}" y="22" font-size="15" font-weight="bold" fill="#0f172a" font-family="sans-serif">${escapeXml(
    title
  )} — Terrain Profile</text>
  <text x="${padL}" y="38" font-size="11" fill="#475569" font-family="sans-serif">H Scale ${escapeXml(
    survey.horizontal_scale
  )} | V Scale ${escapeXml(survey.vertical_scale)} | VE: ${
    survey.vertical_exaggeration
  }x | Datum: ${escapeXml(survey.datum)}</text>
  <rect x="${padL}" y="${padT}" width="${plotW}" height="${plotH}" fill="#f8fafc" stroke="#94a3b8" stroke-width="1"/>
  ${gridLines.join('\n  ')}
  ${fillPath ? `<path d="${fillPath}" fill="rgba(11, 87, 208, 0.14)"/>` : ''}
  ${polyPath ? `<path d="${polyPath}" fill="none" stroke="#0b57d0" stroke-width="2.5"/>` : ''}
  ${markersSvg}
  <text x="${padL + plotW / 2}" y="${
    height - 14
  }" text-anchor="middle" font-size="11" font-weight="bold" fill="#334155" font-family="sans-serif">Cumulative Horizontal Distance (m)</text>
  <text x="18" y="${padT + plotH / 2}" text-anchor="middle" transform="rotate(-90 18 ${
    padT + plotH / 2
  })" font-size="11" font-weight="bold" fill="#334155" font-family="sans-serif">Elevation (${escapeXml(
    survey.datum
  )}, m)</text>
</svg>`;
}

/**
 * Generates a print/PDF-ready HTML terrain profile report containing metadata,
 * scale distortion notes, embedded SVG scaled profile, statistics, and complete point table.
 */
export function generateElevationProfileHtml(
  survey: ElevationSurvey,
  points: SurveyPoint[]
): string {
  const stats = computeSurveyStats(points);
  const svg = generateElevationProfileSvg(survey, points, { width: 880, height: 380 });
  const veWarning = isVerticalExaggerationHigh(survey.vertical_exaggeration)
    ? `<p class="warn">Note: Vertical exaggeration (${survey.vertical_exaggeration}x) amplifies apparent slope steepness relative to true 1:1 geological cross-sections.</p>`
    : '';

  const levelCheck =
    survey.survey_type === 'level_book' ? verifyLevelBookArithmetic(points) : null;

  const rowsHtml = points
    .map(
      (p) => `<tr>
        <td>${escapeXml(p.station_number)}</td>
        <td>${escapeXml(p.point_name || '-')}</td>
        <td>${p.cumulative_distance_m.toFixed(1)}</td>
        <td>${p.elevation != null ? p.elevation.toFixed(2) : 'Unavailable'}</td>
        <td>${
          p.rise_fall_m != null
            ? (p.rise_fall_m >= 0 ? '+' : '') + p.rise_fall_m.toFixed(2)
            : '-'
        }</td>
        <td>${escapeXml(p.source.toUpperCase())}${
        p.accuracy_meters != null ? ` (±${p.accuracy_meters.toFixed(1)}m)` : ''
      }</td>
        <td>${p.latitude.toFixed(5)}, ${p.longitude.toFixed(5)}</td>
        <td>${escapeXml(p.notes || '')}</td>
      </tr>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeXml(survey.name)} — Earth Talk Elevation Profile</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; color: #0f172a; margin: 24px; }
  h1 { font-size: 20px; margin: 0 0 4px; }
  .meta { font-size: 12px; color: #475569; margin-bottom: 14px; }
  .grid { display: grid; grid-template-columns: repeat(4, minmax(120px, 1fr)); gap: 10px; margin-bottom: 16px; }
  .card { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
  .card b { display: block; font-size: 15px; margin-top: 2px; }
  .warn { background: #fef3c7; border: 1px solid #f59e0b; padding: 8px 12px; border-radius: 6px; font-size: 12px; color: #78350f; }
  .svg-wrap { border: 1px solid #cbd5e1; border-radius: 6px; overflow: hidden; margin: 12px 0 18px; }
  table { width: 100%; border-collapse: collapse; font-size: 11px; }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; }
  th { background: #e2e8f0; }
  @media print { body { margin: 10mm; } }
</style>
</head>
<body>
  <h1>${escapeXml(survey.name)}</h1>
  <div class="meta">
    Earth Talk Elevation Survey & Terrain Profile &bull; Type: ${escapeXml(
      survey.survey_type
    )} &bull; Datum: ${escapeXml(survey.datum)} &bull;
    Benchmark: ${escapeXml(survey.benchmark_info || 'Not specified')} &bull; Generated: ${new Date().toLocaleString()}
  </div>
  <div class="grid">
    <div class="card">Horizontal / Vertical Scale<b>${escapeXml(survey.horizontal_scale)} / ${escapeXml(
    survey.vertical_scale
  )}</b></div>
    <div class="card">Vertical Exaggeration<b>${survey.vertical_exaggeration}x</b></div>
    <div class="card">Total Distance<b>${stats.totalDistanceMeters.toFixed(1)} m</b></div>
    <div class="card">Ascent / Descent<b>+${stats.totalAscent.toFixed(
      1
    )}m / -${stats.totalDescent.toFixed(1)}m</b></div>
  </div>
  ${veWarning}
  ${
    levelCheck
      ? `<p class="meta"><strong>Level Book Check:</strong> &Sigma;BS - &Sigma;FS = ${levelCheck.bsMinusFs}m | Last RL - First RL = ${levelCheck.rlMinusRl}m | Status: ${
          levelCheck.isValid ? 'BALANCED' : `MISCLOSURE (${levelCheck.closureError}m)`
        }</p>`
      : ''
  }
  <div class="svg-wrap">${svg}</div>
  <table>
    <thead>
      <tr>
        <th>Station</th>
        <th>Name</th>
        <th>Cum Dist (m)</th>
        <th>Elevation (m)</th>
        <th>Rise/Fall (m)</th>
        <th>Source &amp; Accuracy</th>
        <th>Coordinates</th>
        <th>Notes</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
  </table>
</body>
</html>`;
}
