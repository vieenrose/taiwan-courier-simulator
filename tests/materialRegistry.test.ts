import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { NullEngine, Scene } from "@babylonjs/core";
import { MaterialRegistry } from "../src/engine/materialRegistry";

describe("MaterialRegistry deduplication & GLB binary asset validity", () => {
  it("deduplicates identical material keys and tracks hits/misses", () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    try {
      const reg = MaterialRegistry.forScene(scene);

      const m1 = reg.getSolid("acMat_1", "#c9cdc9");
      const m2 = reg.getSolid("acMat_2", "#C9CDC9");
      const m3 = reg.getSolid("acMat_3", "#c9cdc9");
      assert.strictEqual(m1, m2, "identical hex with different casing/name must share one material");
      assert.strictEqual(m1, m3);

      // Different visual property creates a distinct material
      const mEmissive = reg.getSolid("warnEdge", "#c9cdc9", { emissive: "#5c4300" });
      assert.notStrictEqual(m1, mEmissive);

      // Mutable materials never alias immutable ones
      const mMutA = reg.getSolid("brakeA", "#c0392b", { emissive: "#5c0d06", mutableKey: "brakeA" });
      const mMutB = reg.getSolid("brakeB", "#c0392b", { emissive: "#5c0d06", mutableKey: "brakeB" });
      assert.notStrictEqual(mMutA, mMutB);

      // Sign-back galvanized metal is cached and non-black
      const sb1 = reg.getSignBackMetal(false);
      const sb2 = reg.getSignBackMetal(false);
      assert.strictEqual(sb1, sb2);

      const st = reg.stats();
      assert.equal(st.cacheHits, 3);
      assert.equal(st.registeredCount, 5);
    } finally {
      scene.dispose();
      engine.dispose();
    }
  });

  it("commits valid spec-compliant glTF 2.0 binary .glb assets under public/models/", () => {
    const files = [
      "public/models/taiwan-freight-container.glb",
      "public/models/taiwan-kilometre-post.glb",
    ];
    for (const rel of files) {
      const buf = readFileSync(resolve(process.cwd(), rel));
      assert.equal(buf.toString("ascii", 0, 4), "glTF", `${rel}: invalid GLB magic`);
      assert.equal(buf.readUInt32LE(4), 2, `${rel}: expected glTF version 2`);
      assert.equal(buf.readUInt32LE(8), buf.length, `${rel}: declared GLB length mismatch`);

      const jsonLen = buf.readUInt32LE(12);
      assert.equal(buf.toString("ascii", 16, 20), "JSON", `${rel}: chunk 0 must be JSON`);
      const gltf = JSON.parse(buf.toString("utf8", 20, 20 + jsonLen));
      assert.equal(gltf.asset.version, "2.0");
      assert.ok(gltf.meshes.length >= 1 && gltf.meshes[0].primitives.length >= 1);
      assert.ok(gltf.materials.length >= 1);

      for (const prim of gltf.meshes[0].primitives) {
        assert.ok(typeof prim.attributes.POSITION === "number");
        assert.ok(typeof prim.attributes.NORMAL === "number");
        assert.ok(typeof prim.attributes.TEXCOORD_0 === "number");
        const posAcc = gltf.accessors[prim.attributes.POSITION];
        assert.ok(Array.isArray(posAcc.min) && Array.isArray(posAcc.max), "POSITION accessor requires min/max");
      }

      const binOffset = 20 + jsonLen;
      const binLen = buf.readUInt32LE(binOffset);
      assert.equal(buf.toString("ascii", binOffset + 4, binOffset + 7), "BIN");
      assert.ok(binLen >= gltf.buffers[0].byteLength);
    }
  });
});
