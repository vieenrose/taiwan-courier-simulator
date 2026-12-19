/**
 * Phase 13 WP13.2: merged GPU wet-asphalt wheel spray particle system.
 *
 * One dynamic billboard mesh (`wheelSprayMerged`) + one ShaderMaterial draws tight
 * rooster-tail mist plumes behind the player tractor/trailer axles and nearby AI
 * traffic vehicles. Cells are billboarded on the CPU into a single preallocated
 * vertex buffer and lit/softened procedurally in the fragment shader (1 draw call,
 * 1 material, disabled completely when dry or below the speed threshold).
 */

import {
  Scene,
  Mesh,
  VertexData,
  VertexBuffer,
  ShaderMaterial,
  Effect,
  Vector3,
  Constants,
} from "@babylonjs/core";
import { IS_LOW } from "../quality";
import { shouldEmitWheelSpray, P13_SPRAY_GATE } from "../world/phase13Specs";

export interface SprayEmitterVehicle {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly speedMps: number;
  readonly len: number;
  readonly width: number;
  readonly isScooter?: boolean;
}

export interface SprayUpdateOpts {
  readonly dtSec: number;
  readonly rainIntensity: number;
  readonly wetness: number;
  readonly inTunnel: boolean;
  readonly cameraPos: Vector3;
  readonly playerX: number;
  readonly playerY: number;
  readonly playerZ: number;
  readonly playerYaw: number;
  readonly playerSpeedMps: number;
  readonly trailerX: number;
  readonly trailerZ: number;
  readonly trailerYaw: number;
  readonly coupled: boolean;
  readonly aiVehicles: readonly SprayEmitterVehicle[];
}

export interface WheelSprayStats {
  readonly active: boolean;
  readonly systemCount: number;
  readonly particleCount: number;
  readonly maxParticles: number;
  readonly emitterCount: number;
  readonly aiEmitterCount: number;
  readonly materialName: string;
  readonly meshEnabled: boolean;
  readonly drawCalls: number;
  readonly gatedByRain: boolean;
  readonly gatedBySpeed: boolean;
  readonly rainIntensity: number;
  readonly wetness: number;
  readonly speedThresholdMps: number;
  readonly playerSpeedMps: number;
}

const SPRAY_VERT = `
precision highp float;
attribute vec3 position;
attribute vec2 uv;
attribute vec4 color;
uniform mat4 worldViewProjection;
varying vec2 vUV;
varying vec4 vColor;
void main() {
  vUV = uv;
  vColor = color;
  gl_Position = worldViewProjection * vec4(position, 1.0);
}
`;

const SPRAY_FRAG = `
precision highp float;
varying vec2 vUV;
varying vec4 vColor;
void main() {
  float r = length(vUV * 2.0 - 1.0);
  if (r > 1.0) discard;
  // Soft turbulent mist puff: bright core + feathered edge.
  float core = pow(1.0 - r, 1.9);
  float wisp = 0.72 + 0.28 * sin((vUV.x * 13.7 + vUV.y * 9.1) * 3.14159 + vColor.a * 17.0);
  float alpha = clamp(core * wisp * vColor.a, 0.0, 0.9);
  vec3 col = vColor.rgb * (0.72 + 0.42 * core);
  gl_FragColor = vec4(col, alpha);
}
`;

interface Particle {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; life: number;
  size0: number; size1: number;
  alpha: number;
  seed: number;
}

interface Emitter {
  x: number; y: number; z: number;
  bx: number; bz: number; // backward dir
  rx: number; rz: number; // right dir
  speed: number;
  width: number;
  accum: number;
  scale: number;
}

export class WheelSpraySystem {
  readonly mesh: Mesh;
  readonly material: ShaderMaterial;
  private readonly scene: Scene;
  private readonly capacity: number;
  private readonly particles: Particle[] = [];
  private readonly posBuf: Float32Array;
  private readonly uvBuf: Float32Array;
  private readonly colBuf: Float32Array;
  private active = false;
  private emitterCount = 0;
  private aiEmitterCount = 0;
  private lastRain = 0;
  private lastWetness = 0;
  private lastPlayerSpeed = 0;
  private rng = 97231;
  private readonly speedThresholdMps = P13_SPRAY_GATE.minSpeedMps;
  private readonly rainThreshold = P13_SPRAY_GATE.minRainIntensity;
  private readonly wetnessThreshold = P13_SPRAY_GATE.minWetness;
  private time = 0;

  constructor(scene: Scene) {
    this.scene = scene;
    this.capacity = IS_LOW ? 48 : 160;
    this.posBuf = new Float32Array(this.capacity * 4 * 3);
    this.uvBuf = new Float32Array(this.capacity * 4 * 2);
    this.colBuf = new Float32Array(this.capacity * 4 * 4);
    const idx: number[] = [];
    for (let i = 0; i < this.capacity; i++) {
      const b = i * 4;
      // Quad UVs (0..1)
      const uvs = [0, 0, 1, 0, 1, 1, 0, 1];
      this.uvBuf.set(uvs, i * 8);
      idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    if (!Effect.ShadersStore["ttsWheelSprayVertexShader"]) {
      Effect.ShadersStore["ttsWheelSprayVertexShader"] = SPRAY_VERT;
      Effect.ShadersStore["ttsWheelSprayFragmentShader"] = SPRAY_FRAG;
    }
    const mat = new ShaderMaterial(
      "wheelSprayMat",
      scene,
      { vertex: "ttsWheelSpray", fragment: "ttsWheelSpray" },
      {
        attributes: ["position", "uv", "color"],
        uniforms: ["worldViewProjection"],
        needAlphaBlending: true,
      },
    );
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.alphaMode = Constants.ALPHA_COMBINE;
    this.material = mat;

    const mesh = new Mesh("wheelSprayMerged", scene);
    const vd = new VertexData();
    vd.positions = this.posBuf;
    vd.uvs = this.uvBuf;
    vd.colors = this.colBuf;
    vd.indices = idx;
    vd.applyToMesh(mesh, true);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.alwaysSelectAsActiveMesh = true;
    // Keep enabled briefly at boot so the ShaderMaterial compiles before first rain use (no hitch).
    mesh.setEnabled(true);
    mesh.metadata = { ...(mesh.metadata ?? {}), phase13Spray: true, mergedSystem: true };
    this.mesh = mesh;
    // Pre-compile the shader during boot so the first rain frame never hitches.
    try { void mat.forceCompilationAsync(mesh).catch(() => undefined); } catch { /* ignore */ }
  }

  private rand(): number {
    this.rng = (Math.imul(this.rng, 1664525) + 1013904223) | 0;
    return (this.rng >>> 0) / 4294967296;
  }

  update(opts: SprayUpdateOpts): void {
    const dt = Math.max(0, Math.min(0.08, opts.dtSec || 0));
    this.time += dt;
    this.lastRain = opts.rainIntensity;
    this.lastWetness = opts.wetness;
    this.lastPlayerSpeed = opts.playerSpeedMps;

    const rainGate = opts.rainIntensity > this.rainThreshold && opts.wetness > this.wetnessThreshold && !opts.inTunnel;
    // Global gate: spray only when wet/raining AND the player is above the speed threshold.
    // When the player stops, existing plumes fade out and AI tails are suppressed too.
    const playerSpraying = shouldEmitWheelSpray(opts.rainIntensity, opts.wetness, opts.playerSpeedMps, opts.inTunnel);
    void playerSpraying;

    // Collect emitters (player rear axles + trailer axles + nearby moving AI vehicles)
    const emitters: Emitter[] = [];
    const addAxle = (cx: number, cz: number, yaw: number, halfTrack: number, speed: number, scale: number) => {
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      for (const side of [-1, 1]) {
        emitters.push({
          x: cx + rx * halfTrack * side,
          y: 0,
          z: cz + rz * halfTrack * side,
          bx: -fx * 0.55 + rx * side * 0.25,
          bz: -fz * 0.55 + rz * side * 0.25,
          rx, rz, speed, width: 0.32 * scale, accum: 0, scale,
        });
      }
    };

    if (playerSpraying) {
      const yaw = opts.playerYaw;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      const rx = Math.cos(yaw), rz = -Math.sin(yaw);
      // Tractor drive axle + trailer rear/tag axles
      const driveX = opts.playerX - fx * 0.62;
      const driveZ = opts.playerZ - fz * 0.62;
      addAxle(driveX, driveZ, yaw, 0.98, opts.playerSpeedMps, 1.0);
      if (opts.coupled) {
        const tyaw = opts.trailerYaw;
        const tfx = Math.sin(tyaw), tfz = Math.cos(tyaw);
        const trx = Math.cos(tyaw), trz = -Math.sin(tyaw);
        // trailerX/Z is the tri-axle bogie midpoint (local z = -7.40 from kingpin);
        // its three axles sit at local z = -6.10, -7.40, -8.70 => offsets +1.3, 0, -1.3.
        for (const azOff of [1.30, 0.0, -1.30]) {
          addAxle(
            opts.trailerX + tfx * azOff,
            opts.trailerZ + tfz * azOff,
            tyaw, 1.03, opts.playerSpeedMps, 1.05,
          );
        }
        void rx; void rz; void trx; void trz;
      }
    }

    // AI traffic rooster tails (nearest moving vehicles only)
    let aiCount = 0;
    if (playerSpraying) {
      const candidates = opts.aiVehicles
        .filter((v) => v.speedMps > this.speedThresholdMps)
        .map((v) => ({ v, d: Math.hypot(v.x - opts.playerX, v.z - opts.playerZ) }))
        .filter((o) => o.d < 130)
        .sort((a, b) => a.d - b.d)
        .slice(0, 8);
      for (const { v } of candidates) {
        if (v.isScooter) continue;
        const yaw = v.yaw;
        const fx = Math.sin(yaw), fz = Math.cos(yaw);
        const rear = Math.max(0.8, v.len * 0.30);
        const rx = Math.cos(yaw), rz = -Math.sin(yaw);
        // One emitter per rear wheel pair (rear wheels emit stronger tails)
        const sc = Math.max(0.55, Math.min(1.25, v.width / 2.1));
        addAxle(v.x - fx * rear, v.z - fz * rear, yaw, v.width * 0.36, v.speedMps, sc);
        aiCount++;
        void rx; void rz;
      }
    }
    this.emitterCount = emitters.length;
    this.aiEmitterCount = aiCount * 2;

    // Spawn particles
    if (emitters.length > 0) {
      for (const e of emitters) {
        const intensity = Math.min(1, (e.speed - this.speedThresholdMps) / 14 + 0.25) * opts.rainIntensity * opts.wetness;
        e.accum += dt * (18 + 34 * intensity) * e.scale;
        while (e.accum >= 1) {
          e.accum -= 1;
          if (this.particles.length >= this.capacity) break;
          const jx = (this.rand() - 0.5) * e.width;
          const jz = (this.rand() - 0.5) * e.width;
          const life = 0.32 + this.rand() * 0.52;
          const back = 2.0 + this.rand() * 2.2;
          const up = 0.85 + this.rand() * 1.45 + Math.min(1.4, e.speed * 0.035);
          this.particles.push({
            x: e.x + jx * e.rx,
            y: 0.14 + this.rand() * 0.16,
            z: e.z + jz * e.rz,
            vx: e.bx * back * (0.72 + this.rand() * 0.25) + (this.rand() - 0.5) * 0.8,
            vy: up * (0.85 + this.rand() * 0.4),
            vz: e.bz * back * (0.72 + this.rand() * 0.25) + (this.rand() - 0.5) * 0.8,
            age: 0,
            life,
            size0: (0.20 + this.rand() * 0.16) * e.scale,
            size1: (0.95 + this.rand() * 0.80) * e.scale,
            alpha: 0.36 + this.rand() * 0.30,
            seed: this.rand(),
          });
        }
      }
    }

    // Simulate particles (gravity + drag + expansion) and write billboard vertices
    const cam = opts.cameraPos;
    const right = new Vector3(1, 0, 0);
    const up = new Vector3(0, 1, 0);
    const dx = cam.x - opts.playerX;
    const dz = cam.z - opts.playerZ;
    if (Math.abs(dx) + Math.abs(dz) > 0.1) {
      const len = Math.hypot(dx, dz);
      const fx = dx / len, fz = dz / len;
      right.set(fz, 0, -fx);
      up.set(0, 1, 0);
    }
    // ground height approximate from truck y; particles near road
    const groundY = opts.playerY + 0.03;
    let write = 0;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.particles.splice(i, 1);
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vy -= 1.55 * dt;
      p.vx *= 1 - 1.1 * dt;
      p.vz *= 1 - 1.1 * dt;
      if (p.y < 0.02) { p.y = 0.02; p.vy = Math.abs(p.vy) * 0.18; }
    }

    // Limit to capacity and write billboard quads
    const n = Math.min(this.particles.length, this.capacity);
    for (let i = 0; i < n; i++) {
      const p = this.particles[i];
      const t = p.age / p.life;
      const size = p.size0 + (p.size1 - p.size0) * t;
      const fade = Math.sin(Math.min(1, t * 1.15) * Math.PI);
      const alpha = p.alpha * fade * (1 - t * 0.35);
      const cx = p.x, cy = groundY + p.y, cz = p.z;
      const b = write * 12;
      const rx = right.x * size, rz = right.z * size;
      const uy = up.y * size * 0.85;
      const ux = up.x * size * 0.85;
      // Quad (two up-right triangles) billboard facing camera
      this.posBuf[b] = cx - rx - ux; this.posBuf[b + 1] = cy - uy; this.posBuf[b + 2] = cz - rz;
      this.posBuf[b + 3] = cx + rx - ux; this.posBuf[b + 4] = cy - uy; this.posBuf[b + 5] = cz + rz;
      this.posBuf[b + 6] = cx + rx + ux; this.posBuf[b + 7] = cy + uy; this.posBuf[b + 8] = cz + rz;
      this.posBuf[b + 9] = cx - rx + ux; this.posBuf[b + 10] = cy + uy; this.posBuf[b + 11] = cz - rz;
      const cb = write * 16;
      // Cool humid white mist (brighter near centre, fades over life)
      const tint = 0.72 + 0.12 * p.seed;
      for (let k = 0; k < 4; k++) {
        this.colBuf[cb + k * 4] = tint;
        this.colBuf[cb + k * 4 + 1] = tint + 0.05;
        this.colBuf[cb + k * 4 + 2] = tint + 0.12;
        this.colBuf[cb + k * 4 + 3] = alpha;
      }
      write++;
    }
    // Zero out unused quads so no stale spray lingers
    if (write < this.capacity) {
      this.posBuf.fill(0, write * 12);
      this.colBuf.fill(0, write * 16);
    }
    this.active = write > 0 && rainGate;
    const warmCompile = this.time < 2.0;
    const wantEnabled = this.active || warmCompile;
    if (this.mesh.isEnabled() !== wantEnabled) this.mesh.setEnabled(wantEnabled);
    if (this.active) {
      this.mesh.updateVerticesData(VertexBuffer.PositionKind, this.posBuf, false, false);
      this.mesh.updateVerticesData(VertexBuffer.ColorKind, this.colBuf, false, false);
    }
  }

  getStats(): WheelSprayStats {
    const count = this.particles.length;
    const active = this.active;
    return {
      active,
      systemCount: 1,
      particleCount: active ? count : 0,
      maxParticles: this.capacity,
      emitterCount: active ? this.emitterCount : 0,
      aiEmitterCount: active ? this.aiEmitterCount : 0,
      materialName: this.material.name,
      meshEnabled: this.mesh.isEnabled(),
      drawCalls: active ? 1 : 0,
      gatedByRain: this.lastRain > this.rainThreshold && this.lastWetness > this.wetnessThreshold,
      gatedBySpeed: this.lastPlayerSpeed > this.speedThresholdMps,
      rainIntensity: +this.lastRain.toFixed(3),
      wetness: +this.lastWetness.toFixed(3),
      speedThresholdMps: this.speedThresholdMps,
      playerSpeedMps: +this.lastPlayerSpeed.toFixed(2),
    };
  }

  dispose(): void {
    this.mesh.dispose(false, true);
    this.material.dispose();
  }
}
