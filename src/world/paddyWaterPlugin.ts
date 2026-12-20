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
            if (paddyFlooded > 0.01) {
              vec2 pwd = vPositionW.xz;
              float w1 = sin(pwd.x * 0.82 + uPaddyTime * 1.55) * sin(pwd.y * 0.71 - uPaddyTime * 1.10);
              float w2 = sin(pwd.x * 0.36 - pwd.y * 0.44 + uPaddyTime * 0.82);
              float w3 = sin(pwd.x * 1.65 + pwd.y * 1.24 - uPaddyTime * 1.95);
              vec3 Vp = normalize(vEyePosition.xyz - vPositionW);
              vec3 nWave = normalize(normalW + vec3((w1 * 0.055 + w3 * 0.022), 0.0, (w2 * 0.048 - w1 * 0.036)));
              float fres = pow(1.0 - clamp(dot(nWave, Vp), 0.0, 1.0), 2.4);
              float spec = pow(clamp(dot(reflect(-Vp, nWave), normalize(vec3(0.32, 0.72, -0.28))), 0.0, 1.0), 96.0);
              // Roughness ~0.16 flooded paddy: low-roughness sky Fresnel reflection + sun glint.
              vec3 skyRefl = mix(uPaddySkyHorizon, uPaddySkyZenith, 0.52) * (0.24 + 0.76 * uPaddyDay);
              vec3 waterBody = mix(baseColor.rgb * 0.90, vec3(0.030, 0.098, 0.082) * (0.36 + 0.64 * uPaddyDay), 0.44);
              vec3 rippleCol = vec3(0.024, 0.034, 0.036) * (w1 * 0.55 + w2 * 0.35) * (0.35 + 0.65 * uPaddyDay);
              vec3 floodedCol = waterBody + skyRefl * (0.035 + 0.24 * fres) + rippleCol
                              + vec3(1.0, 0.97, 0.90) * spec * (0.18 + 0.55 * uPaddyDay) * 0.80;
              baseColor.rgb = mix(baseColor.rgb, floodedCol, paddyFlooded * 0.90);
            }
          #endif
        #endif
      `,
    };
  }
}
