/**
 * M11.2 — 90s Fixed Replay Ring Buffer & 5-Preset Photo Mode Runtime (`src/courier/m11ReplayPhotoRuntime.ts`).
 *
 * Bridges the pure deterministic `m11ReplayAndPhotoDirector.ts` engine to live Babylon camera
 * poses, shortest-arc yaw scrub (`t01` in `[0, 1]`), 5 photo presets (`chase_hero`, `low_coastal`,
 * `tunnel_leading`, `drone_panorama`, `cockpit_detail`), clamped FOV `35°..75°`, clean HUD
 * hide/show toggle, and compact postcard metadata overlay & replay scrub bar.
 */

import {
  buildPhotoPostcardStamp,
  createReplayRingBuffer,
  PHOTO_CAMERA_PRESETS,
  pushReplayKeyframe,
  resetReplayRingBuffer,
  scrubReplayAtNormalizedTime,
  solvePhotoCameraState,
} from "./m11/m11ReplayAndPhotoDirector.ts";
import {
  PHOTO_CAMERA_PRESET_IDS,
  REPLAY_FRAME_STEP_SECONDS,
  type ApprovedParodyBrandId,
  type CourierVehicleTierId,
  type PhotoCameraPresetId,
  type PhotoOrbitAdjustment,
  type PhotoPostcardStamp,
  type PhotoSolvedCameraState,
  type ReplayInterpolatedState,
  type ReplayRingBuffer,
  type SouthLinkZoneId,
  type Vec3,
} from "./m11/m11Types.ts";

export interface M11ReplayPhotoSnapshot {
  readonly active: boolean;
  readonly frameCount: number;
  readonly capacity: number;
  readonly scrubT01: number;
  readonly presetId: PhotoCameraPresetId;
  readonly fovDeg: number;
  readonly hideHud: boolean;
  readonly solvedCamera: PhotoSolvedCameraState | null;
  readonly interpolated: ReplayInterpolatedState | null;
  readonly postcard: PhotoPostcardStamp | null;
}

export class M11ReplayPhotoRuntime {
  private readonly buffer: ReplayRingBuffer = createReplayRingBuffer();
  private sampleAccum = 0;
  private frameSeq = 0;
  private simTime = 0;
  private active = false;
  private scrubT01 = 1.0;
  private presetId: PhotoCameraPresetId = "drone_panorama";
  private orbitAdj: PhotoOrbitAdjustment = {};
  private hideHud = false;
  private currentZone: SouthLinkZoneId = "jinlun_viaduct";
  private currentBrand: ApprovedParodyBrandId = "lynxhome";
  private dateIso = "2026-12-24";
  private lastSolved: PhotoSolvedCameraState | null = null;
  private lastInterpolated: ReplayInterpolatedState | null = null;
  private lastPostcard: PhotoPostcardStamp | null = null;

  private readonly overlayEl: HTMLDivElement;

  constructor(private readonly onExit?: () => void) {
    this.overlayEl = document.createElement("div");
    this.overlayEl.id = "m11PhotoReplayOverlay";
    this.overlayEl.style.cssText =
      "position:fixed;inset:0;pointer-events:none;display:none;z-index:52;" +
      "font-family:'Noto Sans TC','PingFang TC','Microsoft JhengHei',sans-serif;color:#f8fafc;";
    document.body.appendChild(this.overlayEl);

    this.overlayEl.addEventListener("click", (ev) => {
      const btn = (ev.target as HTMLElement | null)?.closest("[data-m11p-act]") as HTMLElement | null;
      if (!btn) return;
      ev.stopPropagation();
      const act = btn.dataset.m11pAct;
      if (act === "preset") {
        const pid = btn.dataset.preset as PhotoCameraPresetId | undefined;
        if (pid) this.setPreset(pid);
      } else if (act === "toggleHud") {
        this.setHideHud(!this.hideHud);
      } else if (act === "exit") {
        this.close();
        this.onExit?.();
      }
      this.render();
    });
    this.overlayEl.addEventListener("input", (ev) => {
      const el = ev.target as HTMLInputElement | null;
      if (!el) return;
      if (el.dataset.m11pRange === "scrub") {
        this.scrubT01 = Number(el.value);
        this.recompute();
        this.render();
      } else if (el.dataset.m11pRange === "fov") {
        this.orbitAdj = { ...this.orbitAdj, fovOverrideDeg: Number(el.value) };
        this.recompute();
        this.render();
      }
    });
  }

  recordFrame(
    dtSec: number,
    pose: {
      positionM: Vec3;
      yawRad: number;
      pitchRad: number;
      rollRad: number;
      speedKmh: number;
      steeringRad: number;
      headlightsOn: boolean;
      zoneId: SouthLinkZoneId;
      vehicleTier: CourierVehicleTierId;
    },
  ): void {
    if (this.active) return;
    this.simTime += Math.max(0, dtSec);
    this.sampleAccum += Math.max(0, dtSec);
    if (this.sampleAccum < REPLAY_FRAME_STEP_SECONDS && this.buffer.count > 0) return;
    this.sampleAccum = 0;
    this.frameSeq += 1;
    pushReplayKeyframe(this.buffer, {
      frameSeq: this.frameSeq,
      simTimeSeconds: this.simTime,
      ...pose,
    });
  }

  seedDemoTrack(anchor: Vec3, yawRad: number, zoneId: SouthLinkZoneId, tier: CourierVehicleTierId): void {
    resetReplayRingBuffer(this.buffer);
    this.frameSeq = 0;
    this.simTime = 0;
    const fx = Math.sin(yawRad);
    const fz = Math.cos(yawRad);
    for (let i = 0; i < 60; i++) {
      const d = (i - 30) * 1.4;
      pushReplayKeyframe(this.buffer, {
        frameSeq: i + 1,
        simTimeSeconds: i * 0.5,
        positionM: { x: anchor.x + fx * d, y: anchor.y, z: anchor.z + fz * d },
        yawRad,
        pitchRad: 0,
        rollRad: Math.sin(i * 0.2) * 0.015,
        speedKmh: 58 + Math.sin(i * 0.15) * 8,
        steeringRad: Math.sin(i * 0.12) * 0.08,
        headlightsOn: zoneId === "caopu_tunnel",
        zoneId,
        vehicleTier: tier,
      });
    }
    this.currentZone = zoneId;
    this.scrubT01 = 0.62;
    this.recompute();
  }

  open(opts?: {
    presetId?: PhotoCameraPresetId;
    zoneId?: SouthLinkZoneId;
    brandId?: ApprovedParodyBrandId;
    dateIso?: string;
    scrubT01?: number;
    hideHud?: boolean;
    fovDeg?: number;
  }): M11ReplayPhotoSnapshot {
    this.active = true;
    if (opts?.presetId) this.presetId = opts.presetId;
    if (opts?.zoneId) this.currentZone = opts.zoneId;
    if (opts?.brandId) this.currentBrand = opts.brandId;
    if (opts?.dateIso) this.dateIso = opts.dateIso;
    if (typeof opts?.scrubT01 === "number") this.scrubT01 = Math.max(0, Math.min(1, opts.scrubT01));
    if (typeof opts?.hideHud === "boolean") this.hideHud = opts.hideHud;
    if (typeof opts?.fovDeg === "number") this.orbitAdj = { ...this.orbitAdj, fovOverrideDeg: opts.fovDeg };
    this.recompute();
    this.render();
    return this.getSnapshot();
  }

  close(): void {
    this.active = false;
    this.overlayEl.style.display = "none";
  }

  isActive(): boolean {
    return this.active;
  }

  setPreset(presetId: PhotoCameraPresetId): M11ReplayPhotoSnapshot {
    this.presetId = presetId;
    this.orbitAdj = {};
    this.recompute();
    if (this.active) this.render();
    return this.getSnapshot();
  }

  setScrub(t01: number): M11ReplayPhotoSnapshot {
    this.scrubT01 = Math.max(0, Math.min(1, t01));
    this.recompute();
    if (this.active) this.render();
    return this.getSnapshot();
  }

  setOrbit(adj: PhotoOrbitAdjustment): M11ReplayPhotoSnapshot {
    this.orbitAdj = { ...this.orbitAdj, ...adj };
    this.recompute();
    if (this.active) this.render();
    return this.getSnapshot();
  }

  setHideHud(hide: boolean): void {
    this.hideHud = hide;
    this.recompute();
    if (this.active) this.render();
  }

  private recompute(): void {
    const interp = scrubReplayAtNormalizedTime(this.buffer, this.scrubT01);
    this.lastInterpolated = interp;
    if (!interp) {
      this.lastSolved = null;
      this.lastPostcard = null;
      return;
    }
    this.currentZone = interp.zoneId;
    const solved = solvePhotoCameraState(
      interp.positionM,
      interp.yawRad,
      this.presetId,
      this.orbitAdj,
      this.hideHud,
    );
    this.lastSolved = solved;
    this.lastPostcard = buildPhotoPostcardStamp({
      zoneId: this.currentZone,
      presetId: this.presetId,
      carrierBrandId: this.currentBrand,
      dateIso: this.dateIso,
      fovDeg: solved.fovDeg,
      hideHud: this.hideHud,
    });
  }

  render(): void {
    if (!this.active || !this.lastPostcard || !this.lastSolved || !this.lastInterpolated) {
      this.overlayEl.style.display = "none";
      return;
    }
    this.overlayEl.style.display = "block";
    const pc = this.lastPostcard;
    const sc = this.lastSolved;
    const it = this.lastInterpolated;

    const presetBtns = PHOTO_CAMERA_PRESET_IDS.map((pid) => {
      const spec = PHOTO_CAMERA_PRESETS[pid];
      const on = pid === this.presetId;
      return `<button data-m11p-act="preset" data-preset="${pid}" type="button" style="cursor:pointer;padding:4px 9px;border-radius:6px;border:1px solid ${on ? "#4ad3a4" : "rgba(255,255,255,0.22)"};background:${on ? "rgba(15,118,110,0.78)" : "rgba(15,23,42,0.72)"};color:#f8fafc;font-size:10px;font-weight:700;white-space:nowrap;">${spec.nameZh}</button>`;
    }).join("");

    const controlsHtml = this.hideHud
      ? ""
      : `<div style="position:fixed;bottom:18px;left:50%;transform:translateX(-50%);pointer-events:auto;width:min(760px,92vw);padding:10px 14px;border-radius:12px;background:rgba(10,18,24,0.88);backdrop-filter:blur(8px);border:1.5px solid rgba(74,211,164,0.55);box-shadow:0 12px 32px rgba(0,0,0,0.5);">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:8px;flex-wrap:wrap;">
            <div style="display:flex;gap:5px;flex-wrap:wrap;">${presetBtns}</div>
            <div style="display:flex;gap:6px;">
              <button data-m11p-act="toggleHud" type="button" style="cursor:pointer;padding:4px 9px;border-radius:6px;border:1px solid rgba(56,189,248,0.55);background:rgba(2,132,199,0.45);color:#fff;font-size:10px;font-weight:700;">隱藏介面</button>
              <button data-m11p-act="exit" type="button" style="cursor:pointer;padding:4px 9px;border-radius:6px;border:1px solid rgba(248,113,113,0.55);background:rgba(153,27,27,0.55);color:#fff;font-size:10px;font-weight:700;">退出重播</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 200px;gap:14px;align-items:center;font-size:10.5px;color:#cbd5e1;">
            <label style="display:flex;align-items:center;gap:8px;">
              <span style="white-space:nowrap;color:#6fe6bc;font-weight:700;">90s 重播時間軸</span>
              <input data-m11p-range="scrub" type="range" min="0" max="1" step="0.01" value="${this.scrubT01.toFixed(2)}" style="flex:1;cursor:pointer;" />
              <span style="font-variant-numeric:tabular-nums;min-width:44px;text-align:right;">${Math.round(this.scrubT01 * 100)}%</span>
            </label>
            <label style="display:flex;align-items:center;gap:8px;">
              <span style="white-space:nowrap;">FOV ${Math.round(sc.fovDeg)}°</span>
              <input data-m11p-range="fov" type="range" min="35" max="75" step="1" value="${Math.round(sc.fovDeg)}" style="flex:1;cursor:pointer;" />
            </label>
          </div>
        </div>`;

    this.overlayEl.innerHTML = `
      <div style="position:fixed;top:18px;right:20px;padding:10px 15px;border-radius:10px;background:rgba(10,18,24,0.82);backdrop-filter:blur(6px);border:1.5px solid rgba(251,191,36,0.62);box-shadow:0 8px 24px rgba(0,0,0,0.45);text-align:right;">
        <div style="font-size:9.5px;letter-spacing:1.2px;color:#fde68a;font-weight:700;">${pc.corridorBadgeZh} · POSTCARD #${pc.stampIdHex.toUpperCase()}</div>
        <div style="font-size:15px;font-weight:800;color:#ffffff;margin-top:2px;">${pc.titleZh}</div>
        <div style="font-size:10.5px;color:#cbd5e1;margin-top:2px;">${pc.presetLabelZh} · ${pc.dateIso} · FOV ${Math.round(sc.fovDeg)}° · ${Math.round(it.speedKmh)} km/h</div>
      </div>
      <div style="position:fixed;bottom:14px;left:20px;font-size:10px;color:rgba(255,255,255,0.86);text-shadow:0 1px 6px rgba(0,0,0,0.9);font-weight:600;display:${this.hideHud ? "block" : "none"};">${pc.watermarkZh} · #${pc.stampIdHex.toUpperCase()}</div>
      ${controlsHtml}
    `;
  }

  getSnapshot(): M11ReplayPhotoSnapshot {
    return {
      active: this.active,
      frameCount: this.buffer.count,
      capacity: this.buffer.capacity,
      scrubT01: this.scrubT01,
      presetId: this.presetId,
      fovDeg: this.lastSolved?.fovDeg ?? PHOTO_CAMERA_PRESETS[this.presetId].defaultFovDeg,
      hideHud: this.hideHud,
      solvedCamera: this.lastSolved,
      interpolated: this.lastInterpolated,
      postcard: this.lastPostcard,
    };
  }

  dispose(): void {
    this.overlayEl.remove();
  }
}
