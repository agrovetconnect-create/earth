import type { SurveyPoint } from '../types/elevation-survey.types.js';

/**
 * Haversine horizontal distance formula in meters between two lat/lng coordinates.
 */
export function calculateDistanceMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number
): number {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lon1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lon2)
  ) {
    return 0;
  }
  const R = 6371000; // Earth radius in meters
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

/**
 * Recalculates point order, station numbers, distances, cumulative distances, and rise/fall
 * safely supporting points whose elevation is unavailable (null).
 */
export function recalculateSurveyPoints(points: SurveyPoint[]): SurveyPoint[] {
  let cumulative = 0;
  return points.map((pt, index) => {
    let distPrev = 0;
    let riseFall: number | null = 0;

    if (index > 0) {
      const prev = points[index - 1];
      distPrev = calculateDistanceMeters(prev.latitude, prev.longitude, pt.latitude, pt.longitude);
      cumulative += distPrev;
      if (
        pt.elevation != null &&
        Number.isFinite(pt.elevation) &&
        prev.elevation != null &&
        Number.isFinite(prev.elevation)
      ) {
        riseFall = Math.round((pt.elevation - prev.elevation) * 100) / 100;
      } else {
        riseFall = null;
      }
    } else if (pt.elevation == null || !Number.isFinite(pt.elevation)) {
      riseFall = null;
    }

    return {
      ...pt,
      point_order: index + 1,
      station_number: `STN-${String(index + 1).padStart(3, '0')}`,
      distance_from_prev_m: distPrev,
      cumulative_distance_m: Math.round(cumulative * 10) / 10,
      rise_fall_m: riseFall,
    };
  });
}

/**
 * Moves a point from `fromIndex` to `toIndex` and recalculates stations, distances, and rise/fall.
 */
export function reorderSurveyPoints(
  points: SurveyPoint[],
  fromIndex: number,
  toIndex: number
): SurveyPoint[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= points.length ||
    toIndex >= points.length ||
    fromIndex === toIndex
  ) {
    return recalculateSurveyPoints(points);
  }
  const copy = [...points];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return recalculateSurveyPoints(copy);
}

export interface SurveyStats {
  pointCount: number;
  validElevationCount: number;
  missingElevationCount: number;
  totalDistanceMeters: number;
  minElevation: number | null;
  maxElevation: number | null;
  lowestStation: string | null;
  highestStation: string | null;
  elevationChange: number | null;
  totalAscent: number;
  totalDescent: number;
  maxUphillGradientPct: number;
  maxDownhillGradientPct: number;
  averageGradientPct: number;
}

/**
 * Computes survey statistics (total distance, ascent, descent, gradients, min/max elevation).
 * Gracefully excludes null/unavailable elevations without fabricating values.
 */
export function computeSurveyStats(points: SurveyPoint[]): SurveyStats {
  if (points.length === 0) {
    return {
      pointCount: 0,
      validElevationCount: 0,
      missingElevationCount: 0,
      totalDistanceMeters: 0,
      minElevation: null,
      maxElevation: null,
      lowestStation: null,
      highestStation: null,
      elevationChange: null,
      totalAscent: 0,
      totalDescent: 0,
      maxUphillGradientPct: 0,
      maxDownhillGradientPct: 0,
      averageGradientPct: 0,
    };
  }

  let totalDistanceMeters = 0;
  let totalAscent = 0;
  let totalDescent = 0;
  let maxUphillGradientPct = 0;
  let maxDownhillGradientPct = 0;

  let minElevation: number | null = null;
  let maxElevation: number | null = null;
  let lowestStation: string | null = null;
  let highestStation: string | null = null;
  let firstValid: SurveyPoint | null = null;
  let lastValid: SurveyPoint | null = null;
  let validElevationCount = 0;
  let missingElevationCount = 0;

  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    totalDistanceMeters = pt.cumulative_distance_m;

    if (pt.elevation != null && Number.isFinite(pt.elevation)) {
      validElevationCount += 1;
      if (!firstValid) firstValid = pt;
      lastValid = pt;

      if (minElevation === null || pt.elevation < minElevation) {
        minElevation = pt.elevation;
        lowestStation = pt.station_number;
      }
      if (maxElevation === null || pt.elevation > maxElevation) {
        maxElevation = pt.elevation;
        highestStation = pt.station_number;
      }
    } else {
      missingElevationCount += 1;
    }

    if (i > 0) {
      const prev = points[i - 1];
      if (
        pt.elevation != null &&
        Number.isFinite(pt.elevation) &&
        prev.elevation != null &&
        Number.isFinite(prev.elevation)
      ) {
        const dz = pt.elevation - prev.elevation;
        const dx = pt.distance_from_prev_m;

        if (dz > 0) {
          totalAscent += dz;
        } else if (dz < 0) {
          totalDescent += Math.abs(dz);
        }

        if (dx > 0) {
          const gradPct = (dz / dx) * 100;
          if (gradPct > maxUphillGradientPct) maxUphillGradientPct = gradPct;
          if (gradPct < maxDownhillGradientPct) maxDownhillGradientPct = gradPct;
        }
      }
    }
  }

  const elevationChange =
    firstValid && lastValid && firstValid.elevation != null && lastValid.elevation != null
      ? Math.round((lastValid.elevation - firstValid.elevation) * 100) / 100
      : null;

  const avgSpan =
    firstValid && lastValid ? lastValid.cumulative_distance_m - firstValid.cumulative_distance_m : 0;
  const averageGradientPct =
    elevationChange !== null && avgSpan > 0
      ? Math.round((elevationChange / avgSpan) * 1000) / 10
      : 0;

  return {
    pointCount: points.length,
    validElevationCount,
    missingElevationCount,
    totalDistanceMeters: Math.round(totalDistanceMeters * 10) / 10,
    minElevation: minElevation !== null ? Math.round(minElevation * 100) / 100 : null,
    maxElevation: maxElevation !== null ? Math.round(maxElevation * 100) / 100 : null,
    lowestStation,
    highestStation,
    elevationChange,
    totalAscent: Math.round(totalAscent * 100) / 100,
    totalDescent: Math.round(totalDescent * 100) / 100,
    maxUphillGradientPct: Math.round(maxUphillGradientPct * 10) / 10,
    maxDownhillGradientPct: Math.round(maxDownhillGradientPct * 10) / 10,
    averageGradientPct,
  };
}

/**
 * Computes slope gradient between any two selected survey stations.
 */
export function computeGradientBetweenPoints(
  p1: SurveyPoint,
  p2: SurveyPoint
): {
  valid: boolean;
  horizontalDistanceM: number;
  elevationDiffM: number | null;
  percent: string;
  ratio: string;
  angleDeg: string;
} {
  const dx = Math.abs(p2.cumulative_distance_m - p1.cumulative_distance_m);
  if (
    p1.elevation == null ||
    p2.elevation == null ||
    !Number.isFinite(p1.elevation) ||
    !Number.isFinite(p2.elevation)
  ) {
    return {
      valid: false,
      horizontalDistanceM: Math.round(dx * 10) / 10,
      elevationDiffM: null,
      percent: 'N/A',
      ratio: 'N/A',
      angleDeg: 'N/A',
    };
  }
  const dz = Math.round((p2.elevation - p1.elevation) * 100) / 100;
  const formatted = formatGradient(dz, dx);
  return {
    valid: true,
    horizontalDistanceM: Math.round(dx * 10) / 10,
    elevationDiffM: dz,
    ...formatted,
  };
}

/**
 * Parses scale denominator from string like "1:1000" -> 1000.
 */
export function parseScaleDenominator(scaleStr: string): number {
  if (!scaleStr) return 1000;
  const cleaned = scaleStr.trim().replace(/\s+/g, '');
  const parts = cleaned.split(':');
  if (parts.length === 2) {
    const num = Number(parts[0].replace(/,/g, ''));
    const den = Number(parts[1].replace(/,/g, ''));
    if (Number.isFinite(num) && num > 0 && Number.isFinite(den) && den > 0) {
      return den / num;
    }
  }
  const direct = Number(cleaned.replace(/,/g, ''));
  return !Number.isFinite(direct) || direct <= 0 ? 1000 : direct;
}

/**
 * Calculates vertical exaggeration:
 * VE = Horizontal Scale Denominator / Vertical Scale Denominator
 */
export function calculateVerticalExaggeration(horizontalScale: string, verticalScale: string): number {
  const hDen = parseScaleDenominator(horizontalScale);
  const vDen = parseScaleDenominator(verticalScale);
  if (vDen <= 0) return 1;
  const ve = hDen / vDen;
  return Math.round(ve * 10) / 10;
}

/**
 * Converts a real-world ground distance/elevation (meters) to plotted paper length in centimeters
 * for a given engineering scale (e.g. 1:1000 -> 10m per 1 cm on paper).
 */
export function groundMetersToPaperCm(groundMeters: number, scaleStr: string): number {
  const den = parseScaleDenominator(scaleStr);
  if (den <= 0) return 0;
  return Math.round(((groundMeters * 100) / den) * 100) / 100;
}

/**
 * Returns true if the vertical exaggeration strongly distorts terrain slopes.
 */
export function isVerticalExaggerationHigh(ve: number): boolean {
  return ve > 10 || ve < 0.5;
}

/**
 * Formats gradient into percentage, 1:X ratio, and slope angle in degrees.
 */
export function formatGradient(
  rise: number,
  run: number
): { percent: string; ratio: string; angleDeg: string } {
  if (run <= 0 || !Number.isFinite(rise) || !Number.isFinite(run)) {
    return { percent: '0.0%', ratio: 'Flat', angleDeg: '0.0°' };
  }
  const pct = (rise / run) * 100;
  const angle = Math.atan(rise / run) * (180 / Math.PI);
  let ratio = 'Flat';
  if (Math.abs(rise) >= 0.0001) {
    const ratioVal = Math.max(1, Math.round(run / Math.abs(rise)));
    ratio = rise >= 0 ? `1:${ratioVal}` : `-1:${ratioVal}`;
  }

  return {
    percent: `${Math.round(pct * 10) / 10}%`,
    ratio,
    angleDeg: `${Math.round(angle * 10) / 10}°`,
  };
}

/**
 * Calculates Height of Instrument (HI), Rise/Fall, and Reduced Levels (RL) across a
 * Differential Leveling field book. Supports Benchmarks (BM), Backsight (BS), Intermediate Sight (IS),
 * Foresight (FS), and Change Points / Turning Points (CP with both FS and BS).
 */
export function computeLevelBookPoints(
  points: SurveyPoint[],
  initialBenchmarkRl?: number
): SurveyPoint[] {
  if (points.length === 0) return [];

  const firstRl =
    initialBenchmarkRl != null && Number.isFinite(initialBenchmarkRl)
      ? initialBenchmarkRl
      : points[0].leveling_data?.reduced_level_m ?? points[0].elevation ?? 100;

  let currentHi: number | null = null;
  let prevRl: number = firstRl;
  let prevStaffReading: number | null = null;

  const updated = points.map((pt, idx) => {
    const ld = pt.leveling_data ?? {};
    const bs = ld.backsight_m != null && Number.isFinite(ld.backsight_m) ? ld.backsight_m : null;
    const is =
      ld.intermediatesight_m != null && Number.isFinite(ld.intermediatesight_m)
        ? ld.intermediatesight_m
        : null;
    const fs = ld.foresight_m != null && Number.isFinite(ld.foresight_m) ? ld.foresight_m : null;

    let rl = prevRl;
    let rise: number | null = null;
    let fall: number | null = null;

    if (idx === 0) {
      rl = ld.reduced_level_m != null && Number.isFinite(ld.reduced_level_m) ? ld.reduced_level_m : firstRl;
      if (bs != null) {
        currentHi = Math.round((rl + bs) * 1000) / 1000;
        prevStaffReading = bs;
      }
    } else {
      const targetReading = fs ?? is;
      if (targetReading != null) {
        if (currentHi != null) {
          rl = Math.round((currentHi - targetReading) * 1000) / 1000;
        }
        if (prevStaffReading != null) {
          const diff = Math.round((prevStaffReading - targetReading) * 1000) / 1000;
          if (diff >= 0) {
            rise = diff;
            fall = 0;
          } else {
            rise = 0;
            fall = Math.abs(diff);
          }
        }
        prevStaffReading = targetReading;
      }

      // Change Point (Turning Point): FS closes previous setup, BS opens next instrument setup
      if (bs != null) {
        currentHi = Math.round((rl + bs) * 1000) / 1000;
        prevStaffReading = bs;
      }
    }

    prevRl = rl;
    const isChangePoint = Boolean(ld.is_change_point || (idx > 0 && fs != null && bs != null));
    const role: 'BM' | 'BS' | 'IS' | 'FS' | 'CP' =
      idx === 0 ? 'BM' : isChangePoint ? 'CP' : fs != null ? 'FS' : is != null ? 'IS' : 'BS';

    return {
      ...pt,
      elevation: rl,
      source: 'leveling' as const,
      leveling_data: {
        ...ld,
        point_role: role,
        backsight_m: bs,
        intermediatesight_m: is,
        foresight_m: fs,
        height_of_instrument_m: currentHi,
        reduced_level_m: rl,
        rise_m: rise,
        fall_m: fall,
        is_change_point: isChangePoint,
      },
    };
  });

  return recalculateSurveyPoints(updated);
}

/**
 * Differential Leveling arithmetic check:
 * ΣBS - ΣFS === ΣRise - ΣFall === Last RL - First RL
 */
export function verifyLevelBookArithmetic(points: SurveyPoint[]): {
  sumBs: number;
  sumFs: number;
  sumRise: number;
  sumFall: number;
  startRl: number;
  endRl: number;
  bsMinusFs: number;
  riseMinusFall: number;
  rlMinusRl: number;
  closureError: number;
  isValid: boolean;
} {
  let sumBs = 0;
  let sumFs = 0;
  let sumRise = 0;
  let sumFall = 0;
  const levelingPts = points.filter((p) => p.leveling_data);

  for (const pt of levelingPts) {
    if (pt.leveling_data?.backsight_m != null) sumBs += pt.leveling_data.backsight_m;
    if (pt.leveling_data?.foresight_m != null) sumFs += pt.leveling_data.foresight_m;
    if (pt.leveling_data?.rise_m != null) sumRise += pt.leveling_data.rise_m;
    if (pt.leveling_data?.fall_m != null) sumFall += pt.leveling_data.fall_m;
  }

  const startRl =
    levelingPts.length > 0
      ? levelingPts[0].leveling_data?.reduced_level_m ?? levelingPts[0].elevation ?? 0
      : 0;
  const endRl =
    levelingPts.length > 0
      ? levelingPts[levelingPts.length - 1].leveling_data?.reduced_level_m ??
        levelingPts[levelingPts.length - 1].elevation ??
        0
      : 0;

  const bsMinusFs = Math.round((sumBs - sumFs) * 1000) / 1000;
  const riseMinusFall = Math.round((sumRise - sumFall) * 1000) / 1000;
  const rlMinusRl = Math.round((endRl - startRl) * 1000) / 1000;
  const closureError = Math.round(Math.abs(bsMinusFs - rlMinusRl) * 1000) / 1000;

  const hasRiseFall = sumRise > 0 || sumFall > 0;
  const riseMatches = !hasRiseFall || Math.abs(riseMinusFall - rlMinusRl) < 0.005;

  return {
    sumBs: Math.round(sumBs * 1000) / 1000,
    sumFs: Math.round(sumFs * 1000) / 1000,
    sumRise: Math.round(sumRise * 1000) / 1000,
    sumFall: Math.round(sumFall * 1000) / 1000,
    startRl: Math.round(startRl * 1000) / 1000,
    endRl: Math.round(endRl * 1000) / 1000,
    bsMinusFs,
    riseMinusFall,
    rlMinusRl,
    closureError,
    isValid: closureError < 0.005 && riseMatches,
  };
}
