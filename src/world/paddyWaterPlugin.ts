/**
 * Phase 13 WP13.3: reflective flooded-paddy Shader plugin on the shared
 * Chishang `chishangPaddyWaterMat` StandardMaterial.
 *
 * Vertex color alpha carries the flooded flag (1 = flooded reflective water
 * cell, 0 = dry / ripe field). Adds animated ripple normals, Fresnel sky
 * reflection and sun glint without a new material or draw call; dry cells keep
 * their matte crop palette.
 */

import {
  Scene,
  StandardMaterial,
  MaterialPluginBase,
  UniformBuffer,
  MaterialDefines,
  Color3,
} from "@babylonjs/core";

export class ChishangPaddyWaterPlugin extends MaterialPluginBase {
  private readonly sceneRef: Scene;

  constructor(scene: Scene, material: StandardMaterial) {
    super(material, "ChishangPaddyWaterReflect", 210, { PADDY_WATER_REFLECT: true });
    this.sceneRef = scene;
    this._enable(true);
  }

  prepareDefines(defines: MaterialDefines): void {
    defines["PADDY_WATER_REFLECT"] = true;
  }

  getClassName(): string {
    return "ChishangPaddyWaterPlugin";
  }

  getUniforms() {
    return {
      ubo: [
        { name: "uPaddyTime", size: 1, type: "float" },
        { name: "uPaddySkyHorizon", size: 3, type: "vec3" },
        { name: "uPaddySkyZenith", size: 3, type: "vec3" },
        { name: "uPaddyDay", size: 1, type: "float" },
      ],
      fragment: `
        #ifdef PADDY_WATER_REFLECT
          uniform float uPaddyTime;
          uniform vec3 uPaddySkyHorizon;
          uniform vec3 uPaddySkyZenith;
          uniform float uPaddyDay;
        #endif
      `,
    };
  }

  bindForSubMesh(uniformBuffer: UniformBuffer): void {
    uniformBuffer.updateFloat("uPaddyTime", performance.now() / 1000);
    const fog = this.sceneRef.fogColor ?? new Color3(0.70, 0.80, 0.87);
    uniformBuffer.updateColor3("uPaddySkyHorizon", fog);
    const day = (this.sceneRef as unknown as { __ttsDayFill?: number }).__ttsDayFill ?? 1;
    const zenith = Color3.Lerp(new Color3(0.03, 0.06, 0.13), new Color3(0.42, 0.64, 0.88), day);
    uniformBuffer.updateColor3("uPaddySkyZenith", zenith);
    uniformBuffer.updateFloat("uPaddyDay", day);
  }

  getCustomCode(shaderType: string): { [pointName: string]: string } | null {
    if (shaderType !== "fragment") return null;
    return {
      CUSTOM_FRAGMENT_DEFINITIONS: `
        #ifdef PADDY_WATER_REFLECT
          // Uniforms uPaddyTime/uPaddySkyHorizon/uPaddySkyZenith/uPaddyDay are declared by
          // getUniforms().fragment; no duplicate declarations here.
        #endif
      `,
      CUSTOM_FRAGMENT_UPDATE_DIFFUSE: `
        #ifdef VERTEXCOLOR
          #ifdef PADDY_WATER_REFLECT
            // vColor.a encodes flooded cells (1 = flooded reflective water, 0 = dry crop).
            float paddyFlooded = clamp(vColor.a, 0.0, 1.0);
            if (paddyFlooded <= 0.01) {
              // WP16.2: gentle midday linear lift for dry terraced crop quad
              // ROI (Chishang 75-105 luma) without pushing glints >155.
              baseColor.rgb += vec3(0.020, 0.026, 0.017);
            }
            if (paddyFlooded > 0.01) {
              vec2 pwd = vPositionW.xz;
              float paddyDist = length(vPositionW - vEyePosition.xyz);
              float paddyFar = smoothstep(70.0, 140.0, paddyDist);
              float w1 = sin(pwd.x * 0.82 + uPaddyTime * 1.55) * sin(pwd.y * 0.71 - uPaddyTime * 1.10);
              float w2 = sin(pwd.x * 0.36 - pwd.y * 0.44 + uPaddyTime * 0.82);
              float w3 = sin(pwd.x * 1.65 + pwd.y * 1.24 - uPaddyTime * 1.95) * (1.0 - 0.88 * paddyFar);
              vec3 Vp = normalize(vEyePosition.xyz - vPositionW);
              vec3 nWave = normalize(normalW + vec3((w1 * 0.055 + w3 * 0.022), 0.0, (w2 * 0.048 - w1 * 0.036)) * (1.0 - 0.80 * paddyFar));
              float fres = pow(1.0 - clamp(dot(nWave, Vp), 0.0, 1.0), 2.4);
              float spec = pow(clamp(dot(reflect(-Vp, nWave), normalize(vec3(0.32, 0.72, -0.28))), 0.0, 1.0), 96.0);
              // Roughness ~0.16 flooded paddy: low-roughness sky Fresnel reflection + subdued sun glint.
              float paddyDay = 0.35 + 0.65 * uPaddyDay;
              vec3 skyRefl = mix(uPaddySkyHorizon, uPaddySkyZenith, 0.48) * (0.34 + 0.66 * uPaddyDay);
              // WP16.2: lift flooded celadon-jade water body & far smooth field into the
              // midday two-sided luma band (75-105) while keeping bright glint <155 (<0.5%).
              vec3 waterBody = mix(baseColor.rgb * 0.95, vec3(0.185, 0.285, 0.195) * paddyDay, 0.60);
              vec3 rippleCol = vec3(0.045, 0.060, 0.058) * (w1 * 0.50 + w2 * 0.34) * paddyDay;
              vec3 smoothFar = mix(vec3(0.150, 0.225, 0.160) * paddyDay, waterBody, 0.38);
              vec3 floodedCol = waterBody * 0.94 + skyRefl * (0.040 + 0.16 * fres) + rippleCol * (1.0 - 0.90 * paddyFar)
                              + vec3(1.0, 0.97, 0.90) * spec * (0.10 + 0.40 * uPaddyDay) * 0.14;
              floodedCol = mix(floodedCol, smoothFar, paddyFar * 0.82);
              baseColor.rgb = mix(baseColor.rgb, floodedCol, paddyFlooded * 0.90);
            }
          #endif
        #endif
      `,
    };
  }
}
