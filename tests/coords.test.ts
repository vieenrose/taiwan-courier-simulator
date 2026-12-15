import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { Matrix, Vector3 } from "@babylonjs/core";
import {
  WORLD_NORTH,
  WORLD_SOUTH,
  WORLD_EAST,
  WORLD_WEST,
  WORLD_UP,
  VEHICLE_LEFT,
  LHD_DRIVER_LOCAL_X,
  crossLH,
  worldForwardFromYaw,
  worldRightFromYaw,
  worldLeftFromYaw,
  relativeBearingRad,
  vehicleLocalToWorldXZ,
} from "../src/engine/coords";

const approx = (a: number, b: number, eps = 1e-6) => {
  assert.ok(Math.abs(a - b) <= eps, `expected ${a} ≈ ${b} (diff ${Math.abs(a - b)})`);
};

describe("Canonical Babylon Left-Handed (LH) Coordinate Convention", () => {
  it("matches Babylon Matrix.RotationY and Vector3.Cross across all cardinal headings", () => {
    const up = new Vector3(WORLD_UP.x, WORLD_UP.y, WORLD_UP.z);
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 0.73, -2.14]) {
      const m = Matrix.RotationY(yaw);
      const bFwd = Vector3.TransformNormal(new Vector3(0, 0, 1), m);
      const bRight = Vector3.Cross(up, bFwd);
      const bLeft = Vector3.Cross(bFwd, up);

      const f = worldForwardFromYaw(yaw);
      const r = worldRightFromYaw(yaw);
      const l = worldLeftFromYaw(yaw);

      approx(f.x, bFwd.x); approx(f.z, bFwd.z);
      approx(r.x, bRight.x); approx(r.z, bRight.z);
      approx(l.x, bLeft.x); approx(l.z, bLeft.z);
    }
  });

  it("heading South (-Z) along 台11線 puts Pacific Ocean (+X East) on driver LEFT and mountains (-X West) on driver RIGHT", () => {
    const southYaw = Math.PI;
    const fwd = worldForwardFromYaw(southYaw);
    const left = worldLeftFromYaw(southYaw);
    const right = worldRightFromYaw(southYaw);

    approx(fwd.x, WORLD_SOUTH.x); approx(fwd.z, WORLD_SOUTH.z);
    approx(left.x, WORLD_EAST.x); approx(left.z, WORLD_EAST.z);
    approx(right.x, WORLD_WEST.x); approx(right.z, WORLD_WEST.z);

    // LH cross product checks
    const crossRight = crossLH(WORLD_UP, WORLD_SOUTH);
    const crossLeft = crossLH(WORLD_SOUTH, WORLD_UP);
    approx(crossRight.x, WORLD_WEST.x);
    approx(crossLeft.x, WORLD_EAST.x);
  });

  it("places Taiwan LHD driver at vehicle local -X (driver LEFT)", () => {
    assert.ok(LHD_DRIVER_LOCAL_X < 0, "LHD driver must be on negative X (vehicle left)");
    assert.equal(VEHICLE_LEFT.x, -1);

    // Facing North (yaw=0): vehicle left (-X) is West (-X in world)
    const northEye = vehicleLocalToWorldXZ(0, 0, 0, LHD_DRIVER_LOCAL_X, 3.15);
    approx(northEye.x, -0.62);
    approx(northEye.z, 3.15);

    // Facing South (yaw=pi): vehicle left (-X) is East (+X in world, ocean side!)
    const southEye = vehicleLocalToWorldXZ(230, 0, Math.PI, LHD_DRIVER_LOCAL_X, 3.15);
    approx(southEye.x, 230.62);
    approx(southEye.z, -3.15);
  });

  it("relativeBearingRad returns exact signed angle in all 4 quadrants (+ right = clockwise CSS rotate, - left)", () => {
    // Facing North (yaw = 0): ahead=(0,+1), right=(+1,0), left=(-1,0), behind=(0,-1)
    approx(relativeBearingRad(0, 0, 10), 0);
    approx(relativeBearingRad(0, 10, 0), Math.PI / 2);
    approx(relativeBearingRad(0, -10, 0), -Math.PI / 2);
    approx(Math.abs(relativeBearingRad(0, 0, -10)), Math.PI);
    // Diagonal quadrants while facing North
    assert.ok(relativeBearingRad(0, 5, 5) > 0 && relativeBearingRad(0, 5, 5) < Math.PI / 2, "front-right is (0, +pi/2)");
    assert.ok(relativeBearingRad(0, -5, 5) < 0 && relativeBearingRad(0, -5, 5) > -Math.PI / 2, "front-left is (-pi/2, 0)");
    assert.ok(relativeBearingRad(0, 5, -5) > Math.PI / 2, "rear-right is (+pi/2, +pi)");
    assert.ok(relativeBearingRad(0, -5, -5) < -Math.PI / 2, "rear-left is (-pi, -pi/2)");

    // Facing South (yaw = pi): ahead=(0,-1), right=(-1,0 West), left=(+1,0 East/Ocean), behind=(0,+1)
    approx(relativeBearingRad(Math.PI, 0, -10), 0);
    approx(relativeBearingRad(Math.PI, -10, 0), Math.PI / 2);
    approx(relativeBearingRad(Math.PI, 10, 0), -Math.PI / 2);
    approx(Math.abs(relativeBearingRad(Math.PI, 0, 10)), Math.PI);

    // Facing East (yaw = +pi/2): ahead=(+1,0), right=(0,-1 South), left=(0,+1 North)
    approx(relativeBearingRad(Math.PI / 2, 10, 0), 0);
    approx(relativeBearingRad(Math.PI / 2, 0, -10), Math.PI / 2);
    approx(relativeBearingRad(Math.PI / 2, 0, 10), -Math.PI / 2);

    // Facing West (yaw = -pi/2): ahead=(-1,0), right=(0,+1 North), left=(0,-1 South)
    approx(relativeBearingRad(-Math.PI / 2, -10, 0), 0);
    approx(relativeBearingRad(-Math.PI / 2, 0, 10), Math.PI / 2);
    approx(relativeBearingRad(-Math.PI / 2, 0, -10), -Math.PI / 2);
  });
});
