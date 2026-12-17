// Phase 1 simulation consequences: fuel, damage, fines, fatigue.
// ALL tunables live in SIM_CONFIG below (single source; also exposed via
// window.__tts.state().simConfig for tests/reports). Pure helpers only —
// the per-frame state lives in main.ts and is persisted in the profile.

export const SIM_CONFIG = {
  tankCapacityLitres: 350,
  fuelPriceNTperLitre: 30,
  towFeeNT: 1500,
  towFuelLitres: 60,
  repairPriceNTperPct: 45,
  refuelRateLitresPerSec: 25,
  repairRatePctPerSec: 25,
  restDurationSec: 4,
  /** 100% per 20 min of real driving (LOWFX test boots run 2x — see main.ts). */
  fatigueRatePctPerSec: 100 / (20 * 60),
  fatigueWarningPct: 80,
  fatiguePenaltyPct: 10,
  cargoDamagePayCapPct: 50,
  fineBaseNT: 1200,
  finePerKmhOverLimitNT: 60,
  fineMaxNT: 2500,
  redLightFineNT: 1800,
  speedingToleranceKmh: 10,
  speedingSustainSec: 2,
  townLimitKmh: 40,
  highwayLimitKmh: 80,
  lowFuelPct: 15,
  /** World m -> "shown" East Taiwan km (1:6 scale on the ~30 km RoadGraph network). */
  shownKmPerWorldMetre: 0.006,
} as const;

/** Single source of truth for truck fuel tank capacity (litres). */
export const TANK_CAPACITY_LITRES: number = SIM_CONFIG.tankCapacityLitres;
/** Single source of truth for world-metre to displayed-km compression factor. */
export const DISTANCE_SCALE_KM: number = SIM_CONFIG.shownKmPerWorldMetre;

export function clampPct(v: number): number {
  return Math.max(0, Math.min(100, v));
}

/**
 * Fuel use in litres/second. Base consumption is per *shown* km
 * (28-38 L/100km at cruise, rising with RPM band and throttle and
 * ~12% heavier loaded), plus a small throttle/idle burn so holding the
 * throttle at a standstill still drinks a little.
 */
export function fuelLitresPerSec(o: {
  speedMps: number; throttle: number; rpm: number; loaded: boolean; fuelMultiplier?: number;
}): number {
  const shownKmPerSec = Math.abs(o.speedMps) * SIM_CONFIG.shownKmPerWorldMetre;
  const rpmFrac = Math.max(0, Math.min(1, (o.rpm - 650) / 1450));
  const per100Km = 27 + 6 * rpmFrac + 3 * Math.max(0, Math.min(1, o.throttle));
  const loadFactor = o.loaded ? 1.12 : 1.0;
  const mult = o.fuelMultiplier ?? 1.0;
  return (shownKmPerSec * (per100Km / 100) * loadFactor + Math.max(0, o.throttle) * 0.006) * mult;
}

/**
 * Truck damage % from a collision closing speed (km/h).
 * Below 5 km/h is a scrape (~0); hard hits several % up to a 12% cap per hit.
 */
export function damageFromImpact(closingKmh: number): number {
  if (!Number.isFinite(closingKmh) || closingKmh < 5) return 0;
  return Math.max(0.5, Math.min(12, (closingKmh - 5) * 0.3));
}

/** Statutory threshold for severe speeding under Article 43 (strictly > +40 km/h). */
export const ARTICLE_43_OVER_KMH = 40;
export const ARTICLE_43_BASE_NT = 12000;
export const ARTICLE_43_PER_KMH_NT = 600;
export const ARTICLE_43_MAX_NT = 36000;

/** Taiwan speeding penalty tier: Article 43 for >+40 km/h over, Article 40 otherwise. */
export function speedingArticleFor(overKmh: number): 40 | 43 {
  return overKmh > ARTICLE_43_OVER_KMH ? 43 : 40;
}

/**
 * Fine for a triggered camera/checkpoint:
 *  - Article 40 (<= +40 km/h): base NT$ 1,200 + NT$ 60/kmh over, capped at NT$ 2,500.
 *  - Article 43 (> +40 km/h severe speeding): base NT$ 12,000 + NT$ 600/km beyond the
 *    40 km/h threshold, capped at NT$ 36,000.
 */
export function fineForSpeed(limitKmh: number, speedKmh: number): number {
  const over = Math.max(0, Math.round(speedKmh - limitKmh));
  if (speedingArticleFor(over) === 43) {
    return Math.min(
      ARTICLE_43_MAX_NT,
      ARTICLE_43_BASE_NT + (over - ARTICLE_43_OVER_KMH) * ARTICLE_43_PER_KMH_NT,
    );
  }
  return Math.min(SIM_CONFIG.fineMaxNT, SIM_CONFIG.fineBaseNT + over * SIM_CONFIG.finePerKmhOverLimitNT);
}

/** Cargo-damage pay penalty: damage% of gross, capped at 50% of gross. */
export function cargoPenaltyNT(grossNT: number, cargoDamagePct: number): number {
  const pct = Math.max(0, Math.min(SIM_CONFIG.cargoDamagePayCapPct, cargoDamagePct));
  return Math.round((grossNT * pct) / 100);
}

/** Fatigue pay penalty: -10% of gross once fatigue reaches 100%, until rested. */
export function fatiguePenaltyNT(grossNT: number, fatiguePct: number): number {
  return fatiguePct >= 100 ? Math.round((grossNT * SIM_CONFIG.fatiguePenaltyPct) / 100) : 0;
}

export interface SpeedCameraLike {
  id: string; x: number; z: number; limitKmh: number; radiusM: number;
}
export interface FineEvent {
  cameraId: string; limitKmh: number; speedKmh: number; fineNT: number;
}

interface TrapState { overSec: number; firedThisPass: boolean; cooldownUntilSec: number }

/**
 * Signed speed-camera tracker: one ticket per camera per pass.
 * Sustained >limit+10 km/h for >2 s inside the zone triggers a fine;
 * leaving the zone re-arms the camera (plus a 20 s cooldown).
 */
export class SpeedTrapTracker {
  private traps = new Map<string, TrapState>();

  update(
    dt: number, cameras: SpeedCameraLike[], x: number, z: number,
    speedKmhAbs: number, nowSec: number,
  ): FineEvent | null {
    let fired: FineEvent | null = null;
    for (const cam of cameras) {
      let st = this.traps.get(cam.id);
      if (!st) { st = { overSec: 0, firedThisPass: false, cooldownUntilSec: 0 }; this.traps.set(cam.id, st); }
      const dx = x - cam.x, dz = z - cam.z;
      const inside = dx * dx + dz * dz <= cam.radiusM * cam.radiusM;
      if (!inside) {
        st.overSec = 0;
        st.firedThisPass = false;
        continue;
      }
      if (speedKmhAbs > cam.limitKmh + SIM_CONFIG.speedingToleranceKmh) {
        st.overSec += dt;
      } else {
        st.overSec = 0;
      }
      if (!fired && st.overSec >= SIM_CONFIG.speedingSustainSec
        && !st.firedThisPass && nowSec >= st.cooldownUntilSec) {
        st.firedThisPass = true;
        st.cooldownUntilSec = nowSec + 20;
        st.overSec = 0;
        fired = {
          cameraId: cam.id, limitKmh: cam.limitKmh, speedKmh: speedKmhAbs,
          fineNT: fineForSpeed(cam.limitKmh, speedKmhAbs),
        };
      }
    }
    return fired;
  }

  reset() { this.traps.clear(); }
}
