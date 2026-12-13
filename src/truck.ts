import {
  Scene, Vector3, MeshBuilder, StandardMaterial, Color3, TransformNode,
  Color4,
} from "@babylonjs/core";
import { solidMaterial, trailerSideMaterial, shopSignMaterial } from "./textures";
import type { Collider, ConeProp } from "./world";

export interface DriveInput {
  throttle: number; // 0..1
  brake: number;    // 0..1 (brake, or reverse when stopped)
  steer: number;    // -1 (right/D) .. +1 (left/A)
  handbrake: boolean;
}

export interface TruckTelemetry {
  speed: number;          // m/s signed
  speedKmh: number;
  rpm: number;
  gear: string;
  steeringAngle: number;  // rad, visual front wheel
  heading: number;        // yaw tractor
  trailerHeading: number;
  x: number; z: number;
  trailerX: number; trailerZ: number;
  offroad: boolean;
  wrongWay: boolean;
  jackknife: number;      // rad between tractor and trailer
  hitSomething: boolean;  // this step
  knockedCone: boolean;
}

/**
 * Custom arcade vehicle constraint (documented Havok fallback for the vehicle):
 *  - Tractor: kinematic bicycle model with speed-sensitive steering,
 *    engine/brake/drag curves tuned for a heavy truck.
 *  - Trailer: articulated constraint — the trailer axle is kept a fixed
 *    kingpin distance from the fifth wheel and rolls along its own heading,
 *    which produces natural trailer follow / jackknife behaviour when reversing.
 * Havok (when available) still powers static world bodies and dynamic
 * props (crates, barrels, cones); see havok.ts / world.ts.
 */
export class Truck {
  scene: Scene;
  // tractor state: origin at rear tandem axle midpoint, ground level
  x = 0; z = 0; yaw = 0; speed = 0;
  // trailer state: axle midpoint
  trailerX = 0; trailerZ = 0; trailerYaw = 0; trailerSpeed = 0;
  wheelbase = 3.9;          // front axle to rear tandem midpoint
  kingpinToTrailerAxle = 7.4;
  hitchAheadOfRearAxle = 0.5; // fifth wheel ahead of tractor origin
  steerAngle = 0;
  wheelSpin = 0; trailerWheelSpin = 0;
  offroad = false; wrongWay = false;
  hitSomething = false; knockedConeFlag = false;
  private accelSmoothed = 0;

  tractorRoot!: TransformNode;
  trailerRoot!: TransformNode;
  cabGroup!: TransformNode;
  private frontWheelPivots: TransformNode[] = [];
  private wheelSpinners: TransformNode[] = [];
  private trailerSpinners: TransformNode[] = [];
  private bodyRollNode!: TransformNode;

  constructor(scene: Scene) {
    this.scene = scene;
    this.buildTractor();
    this.buildTrailer();
  }

  private buildTractor() {
    const scene = this.scene;
    const root = new TransformNode("tractor", scene);
    this.tractorRoot = root;
    const roll = new TransformNode("tractorBodyRoll", scene);
    roll.parent = root;
    this.bodyRollNode = roll;

    const cabPaint = solidMaterial(scene, "cabPaint", "#d8622a", { emissive: "#331204" });
    cabPaint.specularColor = new Color3(0.4, 0.35, 0.3);
    const darkMat = solidMaterial(scene, "chassisMat", "#2b2e33");
    const chromeMat = solidMaterial(scene, "chromeMat", "#b9c0c6");
    chromeMat.specularColor = new Color3(0.7, 0.7, 0.7);
    const glassMat = solidMaterial(scene, "cabGlass", "#18242f");
    glassMat.specularColor = new Color3(0.6, 0.75, 0.85);

    const cab = new TransformNode("cabGroup", scene);
    cab.parent = roll;
    this.cabGroup = cab;

    // chassis rails
    const chassis = MeshBuilder.CreateBox("chassis", { width: 1.9, height: 0.55, depth: 6.6 }, scene);
    chassis.material = darkMat; chassis.position.set(0, 0.95, 0.1); chassis.parent = roll; chassis.receiveShadows = true;
    // cab-over cab body (front at +Z)
    const cabBody = MeshBuilder.CreateBox("cabBody", { width: 2.5, height: 2.5, depth: 2.1 }, scene);
    cabBody.material = cabPaint; cabBody.position.set(0, 2.45, 2.45); cabBody.parent = cab; cabBody.receiveShadows = true;
    const cabLower = MeshBuilder.CreateBox("cabLower", { width: 2.5, height: 0.9, depth: 1.4 }, scene);
    cabLower.material = cabPaint; cabLower.position.set(0, 1.35, 2.75); cabLower.parent = cab;
    // windshield (front face, +Z)
    const windshield = MeshBuilder.CreateBox("windshield", { width: 2.2, height: 1.15, depth: 0.08 }, scene);
    windshield.material = glassMat; windshield.position.set(0, 3.05, 3.53); windshield.parent = cab;
    // side windows
    for (const sx of [-1, 1]) {
      const win = MeshBuilder.CreateBox("sideWindow", { width: 0.06, height: 0.95, depth: 1.3 }, scene);
      win.material = glassMat; win.position.set(sx * 1.27, 3.0, 2.5); win.parent = cab;
      // mirrors
      const arm = MeshBuilder.CreateBox("mirrorArm", { width: 0.5, height: 0.07, depth: 0.07 }, scene);
      arm.material = darkMat; arm.position.set(sx * 1.5, 3.5, 3.35); arm.parent = cab; arm.rotation.z = sx * 0.35;
      const mirror = MeshBuilder.CreateBox("mirror", { width: 0.1, height: 0.55, depth: 0.3 }, scene);
      mirror.material = darkMat; mirror.position.set(sx * 1.72, 3.45, 3.35); mirror.parent = cab;
      // steps
      const step = MeshBuilder.CreateBox("cabStep", { width: 0.55, height: 0.12, depth: 0.9 }, scene);
      step.material = chromeMat; step.position.set(sx * 1.35, 0.95, 2.9); step.parent = cab;
    }
    // grille + bumper + headlights
    const grille = MeshBuilder.CreateBox("grille", { width: 1.7, height: 0.85, depth: 0.1 }, scene);
    grille.material = chromeMat; grille.position.set(0, 1.55, 3.48); grille.parent = cab;
    const bumper = MeshBuilder.CreateBox("bumper", { width: 2.55, height: 0.45, depth: 0.25 }, scene);
    bumper.material = darkMat; bumper.position.set(0, 0.95, 3.5); bumper.parent = cab;
    const headMat = solidMaterial(scene, "headlightMat", "#ffe9a8", { emissive: "#9a7d24" });
    for (const sx of [-0.85, 0.85]) {
      const hl = MeshBuilder.CreateBox("headlight", { width: 0.5, height: 0.28, depth: 0.08 }, scene);
      hl.material = headMat; hl.position.set(sx, 1.95, 3.53); hl.parent = cab;
    }
    // roof marker lights
    for (let i = -2; i <= 2; i++) {
      const ml = MeshBuilder.CreateBox("roofLight", { width: 0.16, height: 0.1, depth: 0.08 }, scene);
      ml.material = headMat; ml.position.set(i * 0.45, 3.75, 3.52); ml.parent = cab;
    }
    // sleeper pod behind the cab (COE tractor with sleeper, fictional/unbadged)
    const sleeper = MeshBuilder.CreateBox("sleeper", { width: 2.3, height: 2.35, depth: 1.15 }, scene);
    sleeper.material = cabPaint; sleeper.position.set(0, 2.35, 0.72); sleeper.parent = cab; sleeper.receiveShadows = true;
    for (const sx of [-1, 1]) {
      const slit = MeshBuilder.CreateBox("sleeperWindow", { width: 0.06, height: 0.55, depth: 0.7 }, scene);
      slit.material = glassMat; slit.position.set(sx * 1.17, 2.9, 0.72); slit.parent = cab;
    }
    // roof air deflector (angled panel above cab, painted body colour with chrome edge)
    const deflector = MeshBuilder.CreateBox("roofDeflector", { width: 2.3, height: 1.5, depth: 0.09 }, scene);
    deflector.material = cabPaint; deflector.position.set(0, 4.35, 1.95); deflector.rotation.x = 0.42; deflector.parent = cab;
    const deflectorEdge = MeshBuilder.CreateBox("roofDeflectorEdge", { width: 2.34, height: 0.14, depth: 0.12 }, scene);
    deflectorEdge.material = chromeMat; deflectorEdge.position.set(0, 5.02, 1.68); deflectorEdge.rotation.x = 0.42; deflectorEdge.parent = cab;
    // sun visor above windshield
    const visor = MeshBuilder.CreateBox("sunVisor", { width: 2.3, height: 0.08, depth: 0.55 }, scene);
    visor.material = cabPaint; visor.position.set(0, 3.72, 3.72); visor.rotation.x = -0.18; visor.parent = cab;
    // exhaust stack behind cab
    const stack = MeshBuilder.CreateCylinder("exhaust", { diameter: 0.22, height: 3.4, tessellation: 10 }, scene);
    stack.material = chromeMat; stack.position.set(-1.3, 2.4, 0.95); stack.parent = roll;
    // fuel tanks
    for (const sx of [-1, 1]) {
      const tank = MeshBuilder.CreateCylinder("fuelTank", { diameter: 0.62, height: 2.2, tessellation: 12 }, scene);
      tank.material = chromeMat; tank.rotation.x = Math.PI / 2;
      tank.position.set(sx * 1.05, 0.95, 0.9); tank.parent = roll;
    }
    // fifth wheel plate
    const fifth = MeshBuilder.CreateCylinder("fifthWheel", { diameter: 1.5, height: 0.18, tessellation: 16 }, scene);
    fifth.material = darkMat; fifth.position.set(0, 1.28, this.hitchAheadOfRearAxle); fifth.parent = roll;
    // rear mudguards
    const mudMat = solidMaterial(scene, "mudguardMat", "#3a3d40");
    for (const sx of [-1, 1]) {
      const mud = MeshBuilder.CreateBox("mudguard", { width: 0.7, height: 0.1, depth: 3.4 }, scene);
      mud.material = mudMat; mud.position.set(sx * 1.05, 1.12, -1.2); mud.parent = roll;
      // tail lights
      const tail = MeshBuilder.CreateBox("tailLight", { width: 0.4, height: 0.18, depth: 0.08 }, scene);
      tail.material = solidMaterial(scene, "tailMat", "#c0392b", { emissive: "#5c0d06" });
      tail.position.set(sx * 0.9, 0.95, -2.62); tail.parent = roll;
    }

    // wheels: front steer pair, rear tandem pairs
    const tyreMat = solidMaterial(scene, "tyreMat", "#16161a");
    const hubMat = solidMaterial(scene, "hubMat", "#9aa2a8");
    const makeWheel = (parent: TransformNode, x: number, y: number, z: number, steered: boolean) => {
      const pivot = new TransformNode("wheelPivot", scene);
      pivot.position.set(x, y, z); pivot.parent = parent;
      const spin = new TransformNode("wheelSpin", scene);
      spin.parent = pivot;
      const tyre = MeshBuilder.CreateCylinder("tyre", { diameter: 1.04, height: 0.42, tessellation: 18 }, scene);
      tyre.material = tyreMat; tyre.rotation.z = Math.PI / 2; tyre.parent = spin; tyre.receiveShadows = true;
      const hub = MeshBuilder.CreateCylinder("hub", { diameter: 0.5, height: 0.46, tessellation: 12 }, scene);
      hub.material = hubMat; hub.rotation.z = Math.PI / 2; hub.parent = spin;
      if (steered) this.frontWheelPivots.push(pivot);
      this.wheelSpinners.push(spin);
      return pivot;
    };
    makeWheel(root, -1.12, 0.52, this.wheelbase, true);
    makeWheel(root, 1.12, 0.52, this.wheelbase, true);
    makeWheel(root, -1.12, 0.52, -0.75, false);
    makeWheel(root, 1.12, 0.52, -0.75, false);
    makeWheel(root, -1.12, 0.52, -2.05, false);
    makeWheel(root, 1.12, 0.52, -2.05, false);
  }

  private buildTrailer() {
    const scene = this.scene;
    const root = new TransformNode("trailer", scene);
    this.trailerRoot = root;
    const sideMat = trailerSideMaterial(scene);
    const plainMat = solidMaterial(scene, "trailerPlain", "#e8e4da");
    const darkMat = solidMaterial(scene, "trailerDark", "#2b2e33");
    const redMat = solidMaterial(scene, "trailerRed", "#c0392b", { emissive: "#4d0d06" });

    // box: front overhang +0.9 ahead of kingpin, rear at -8.6
    const boxMats: StandardMaterial[] = [];
    // Babylon box material assignment per face is complex; use side texture on a slightly larger thin panel approach:
    const box = MeshBuilder.CreateBox("trailerBox", { width: 2.6, height: 2.85, depth: 9.5 }, scene);
    box.material = plainMat; box.position.set(0, 2.35, -3.85); box.parent = root; box.receiveShadows = true;
    for (const sx of [-1, 1]) {
      const panel = MeshBuilder.CreatePlane("trailerPanel", { width: 9.4, height: 2.8 }, scene);
      panel.material = sideMat;
      panel.position.set(sx * 1.32, 2.35, -3.85);
      panel.rotation.y = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
      panel.parent = root;
    }
    const roof = MeshBuilder.CreateBox("trailerRoof", { width: 2.65, height: 0.12, depth: 9.55 }, scene);
    roof.material = plainMat; roof.position.set(0, 3.82, -3.85); roof.parent = root;
    const rearDoor = MeshBuilder.CreateBox("trailerRear", { width: 2.4, height: 2.6, depth: 0.1 }, scene);
    rearDoor.material = plainMat; rearDoor.position.set(0, 2.35, -8.62); rearDoor.parent = root;
    const rearSign = MeshBuilder.CreatePlane("trailerRearSign", { width: 2.3, height: 1.15 }, scene);
    rearSign.material = shopSignMaterial(scene, "trailerRearSignMat", "榮聯貨運", "#b03a2e");
    rearSign.position.set(0, 2.9, -8.69); rearSign.rotation.y = 0; rearSign.parent = root;
    const rearStripe = MeshBuilder.CreateBox("trailerRearStripe", { width: 2.4, height: 0.32, depth: 0.06 }, scene);
    rearStripe.material = redMat; rearStripe.position.set(0, 1.35, -8.69); rearStripe.parent = root;
    for (const sx of [-1, 1]) {
      const tail = MeshBuilder.CreateBox("trailerTail", { width: 0.42, height: 0.2, depth: 0.08 }, scene);
      tail.material = redMat; tail.position.set(sx * 1.0, 1.15, -8.68); tail.parent = root;
      const mud = MeshBuilder.CreateBox("trailerMud", { width: 0.6, height: 0.08, depth: 3.2 }, scene);
      mud.material = darkMat; mud.position.set(sx * 1.05, 1.05, -7.4); mud.parent = root;
    }
    // landing gear + kingpin plate underside
    const frame = MeshBuilder.CreateBox("trailerFrame", { width: 2.0, height: 0.35, depth: 9.2 }, scene);
    frame.material = darkMat; frame.position.set(0, 0.85, -3.85); frame.parent = root;
    for (const sx of [-0.7, 0.7]) {
      const leg = MeshBuilder.CreateBox("landingLeg", { width: 0.14, height: 0.85, depth: 0.14 }, scene);
      leg.material = darkMat; leg.position.set(sx, 0.42, 0.2); leg.parent = root;
    }
    // tandem wheels at local z -6.7 and -8.0 (axle reference -7.4)
    const tyreMat = solidMaterial(scene, "trailerTyreMat", "#16161a");
    const hubMat = solidMaterial(scene, "trailerHubMat", "#9aa2a8");
    const makeWheel = (x: number, z: number) => {
      const spin = new TransformNode("trailerWheelSpin", scene);
      spin.position.set(x, 0.52, z); spin.parent = root;
      const tyre = MeshBuilder.CreateCylinder("trailerTyre", { diameter: 1.04, height: 0.42, tessellation: 18 }, scene);
      tyre.material = tyreMat; tyre.rotation.z = Math.PI / 2; tyre.parent = spin;
      const hub = MeshBuilder.CreateCylinder("trailerHub", { diameter: 0.5, height: 0.46, tessellation: 12 }, scene);
      hub.material = hubMat; hub.rotation.z = Math.PI / 2; hub.parent = spin;
      this.trailerSpinners.push(spin);
    };
    makeWheel(-1.12, -6.7); makeWheel(1.12, -6.7);
    makeWheel(-1.12, -8.0); makeWheel(1.12, -8.0);
    void boxMats; void Color4;
  }

  setPose(x: number, z: number, yaw: number) {
    this.x = x; this.z = z; this.yaw = yaw; this.speed = 0;
    const fwd = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const hitchX = x + fwd.x * this.hitchAheadOfRearAxle;
    const hitchZ = z + fwd.z * this.hitchAheadOfRearAxle;
    this.trailerYaw = yaw;
    this.trailerX = hitchX - fwd.x * this.kingpinToTrailerAxle;
    this.trailerZ = hitchZ - fwd.z * this.kingpinToTrailerAxle;
    this.trailerSpeed = 0;
    this.steerAngle = 0;
    this.syncMeshes(0);
  }

  private hitch(): { x: number; z: number } {
    return {
      x: this.x + Math.sin(this.yaw) * this.hitchAheadOfRearAxle,
      z: this.z + Math.cos(this.yaw) * this.hitchAheadOfRearAxle,
    };
  }

  update(dt: number, input: DriveInput, opts: {
    offroad: boolean; wrongWay: boolean;
    colliders: Collider[]; cones: ConeProp[];
    onKnockCone?: (c: ConeProp, x: number, z: number) => void;
  }) {
    this.hitSomething = false; this.knockedConeFlag = false;
    this.offroad = opts.offroad; this.wrongWay = opts.wrongWay;

    // --- speed-sensitive steering ---
    const absSpeed = Math.abs(this.speed);
    const maxSteer = 0.62 / (1 + absSpeed * 0.09); // rad at front wheels (less at speed)
    const steerTarget = input.steer * maxSteer;
    // steering moves faster than it returns for a heavy-truck feel
    const rate = input.steer !== 0 ? 2.6 : 3.6;
    this.steerAngle += clamp(steerTarget - this.steerAngle, -rate * dt, rate * dt);

    // --- longitudinal: engine / brake / drag ---
    const topSpeed = opts.offroad ? 9 : 29; // m/s ≈ 104 km/h on road
    const topReverse = -7;
    let accel = 0;
    const enginePower = 3.1 * (1 - Math.max(0, this.speed) / (topSpeed + 4));
    if (input.throttle > 0) {
      if (this.speed < 0) accel -= 5.5 * input.brake + 0; // braking handled below
      accel += input.throttle * Math.max(0.35, enginePower) * (this.speed < topSpeed ? 1 : 0);
      if (this.speed >= topSpeed) accel = Math.min(accel, 0);
    }
    if (input.brake > 0) {
      if (this.speed > 0.4) accel -= 6.5 * input.brake;
      else accel -= 2.4 * input.brake; // pull away in reverse
    }
    if (input.handbrake) accel -= Math.sign(this.speed) * 7.5;
    // drag + rolling resistance (heavier offroad)
    accel -= this.speed * (opts.offroad ? 0.55 : 0.045);
    accel -= Math.sign(this.speed) * (opts.offroad ? 1.4 : 0.35);
    if (input.throttle === 0 && input.brake === 0 && Math.abs(this.speed) < 0.25) accel = -this.speed * 8;
    if (this.speed < topReverse) accel = Math.max(accel, 0, -this.speed);
    if (this.speed < topReverse) this.speed = topReverse;
    const prevSpeed = this.speed;
    this.speed += accel * dt;
    if (this.speed > topSpeed && prevSpeed <= topSpeed) this.speed = Math.min(this.speed, topSpeed + 1);
    if (Math.abs(this.speed) < 0.02 && input.throttle === 0 && input.brake === 0) this.speed = 0;
    this.accelSmoothed += (accel - this.accelSmoothed) * Math.min(1, dt * 5);

    // --- tractor bicycle model ---
    const yawRate = (this.speed / this.wheelbase) * Math.tan(this.steerAngle);
    this.yaw += yawRate * dt;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.x += fx * this.speed * dt;
    this.z += fz * this.speed * dt;

    // --- articulated trailer constraint ---
    const prevHitch = this.hitch();
    void prevHitch;
    const h = this.hitch();
    // trailer axle rolls along its own heading by the hitch motion projected on it
    let tx = this.trailerX, tz = this.trailerZ;
    const tfx = Math.sin(this.trailerYaw), tfz = Math.cos(this.trailerYaw);
    // distance hitch has moved since last step approximated via speed direction — use constraint solve:
    // desired axle = hitch - dirToAxle * L, dirToAxle from old axle to hitch, but rotate dir by hitch lateral motion
    let dirX = h.x - tx, dirZ = h.z - tz;
    const len = Math.hypot(dirX, dirZ) || 1;
    dirX /= len; dirZ /= len;
    // trailer forward speed = component of hitch velocity along trailer forward.
    // Hitch velocity approx: tractor speed along its forward (+ lateral from yaw rate at hitch offset)
    const hitchVx = fx * this.speed + Math.cos(this.yaw) * yawRate * this.hitchAheadOfRearAxle;
    const hitchVz = fz * this.speed - Math.sin(this.yaw) * yawRate * this.hitchAheadOfRearAxle;
    this.trailerSpeed = hitchVx * tfx + hitchVz * tfz;
    tx += tfx * this.trailerSpeed * dt;
    tz += tfz * this.trailerSpeed * dt;
    // re-constrain axle to exactly L behind hitch
    dirX = h.x - tx; dirZ = h.z - tz;
    const len2 = Math.hypot(dirX, dirZ) || 1;
    dirX /= len2; dirZ /= len2;
    // clamp jackknife to ~66 degrees so reversing stays recoverable
    let newTrailerYaw = Math.atan2(dirX, dirZ);
    let rel = wrapAngle(newTrailerYaw - this.yaw);
    const maxRel = 1.15;
    if (rel > maxRel || rel < -maxRel) {
      newTrailerYaw = this.yaw + clamp(rel, -maxRel, maxRel);
      dirX = Math.sin(newTrailerYaw); dirZ = Math.cos(newTrailerYaw);
    }
    this.trailerYaw = newTrailerYaw;
    this.trailerX = h.x - dirX * this.kingpinToTrailerAxle;
    this.trailerZ = h.z - dirZ * this.kingpinToTrailerAxle;

    // --- collisions (circles) ---
    this.resolveCollisions(opts.colliders, opts.cones, opts.onKnockCone);

    // --- wheel spin ---
    this.wheelSpin += (this.speed / 0.52) * dt;
    this.trailerWheelSpin += (this.trailerSpeed / 0.52) * dt;
    this.syncMeshes(dt);
  }

  private resolveCollisions(colliders: Collider[], cones: ConeProp[], onKnock?: (c: ConeProp, x: number, z: number) => void) {
    const tractorPts = this.pointsAlong(this.x, this.z, this.yaw, [2.6, 0.6, -1.6], 1.35);
    const trailerPts = this.pointsAlong(this.trailerX, this.trailerZ, this.trailerYaw, [7.4, 3.5, -0.6], 1.45);
    let speedDamp = 1;
    const pushOut = (px: number, pz: number, r: number, c: Collider) => {
      const dx = px - c.x, dz = pz - c.z;
      const d = Math.hypot(dx, dz);
      const minD = r + c.r;
      if (d > 0.0001 && d < minD) {
        const push = minD - d;
        return { x: (dx / d) * push, z: (dz / d) * push, hit: true };
      }
      return { x: 0, z: 0, hit: false };
    };
    for (const c of colliders) {
      // broadphase
      if (Math.abs(c.x - this.x) > 30 || Math.abs(c.z - this.z) > 30) {
        if (Math.abs(c.x - this.trailerX) > 30 || Math.abs(c.z - this.trailerZ) > 30) continue;
      }
      let moved = { x: 0, z: 0 };
      for (const p of tractorPts) { const r = pushOut(p.x, p.z, p.r, c); if (r.hit) { moved.x += r.x; moved.z += r.z; } }
      if (moved.x !== 0 || moved.z !== 0) {
        const m = Math.hypot(moved.x, moved.z) || 1;
        const use = Math.max(Math.abs(moved.x), 0); void use;
        this.x += moved.x / Math.max(1, tractorPts.length * 0.5);
        this.z += moved.z / Math.max(1, tractorPts.length * 0.5);
        void m;
        speedDamp = Math.min(speedDamp, 0.35);
        this.hitSomething = true;
      }
      moved = { x: 0, z: 0 };
      for (const p of trailerPts) { const r = pushOut(p.x, p.z, p.r, c); if (r.hit) { moved.x += r.x; moved.z += r.z; } }
      if (moved.x !== 0 || moved.z !== 0) {
        this.trailerX += moved.x / Math.max(1, trailerPts.length * 0.5);
        this.trailerZ += moved.z / Math.max(1, trailerPts.length * 0.5);
        speedDamp = Math.min(speedDamp, 0.5);
        this.hitSomething = true;
      }
    }
    for (const cone of cones) {
      if (cone.knocked) continue;
      const pts = [...tractorPts, ...trailerPts];
      for (const p of pts) {
        const dx = p.x - cone.x, dz = p.z - cone.z;
        if (dx * dx + dz * dz < (p.r + 0.45) * (p.r + 0.45)) {
          cone.knocked = true; // world.knockCone also flips this; keep single source below
          cone.knocked = false;
          if (onKnock) onKnock(cone, this.x, this.z);
          else { cone.knocked = true; cone.fallDir = Math.atan2(-dx, -dz); }
          this.knockedConeFlag = true;
          speedDamp = Math.min(speedDamp, 0.85);
          break;
        }
      }
    }
    if (speedDamp < 1) {
      this.speed *= speedDamp;
      this.trailerSpeed *= speedDamp;
    }
  }

  private pointsAlong(cx: number, cz: number, yaw: number, offsets: number[], r: number) {
    const fx = Math.sin(yaw), fz = Math.cos(yaw);
    return offsets.map((o) => ({ x: cx + fx * o, z: cz + fz * o, r }));
  }

  private syncMeshes(_dt: number) {
    this.tractorRoot.position.set(this.x, 0.12, this.z);
    this.tractorRoot.rotation.y = this.yaw;
    // subtle body roll/pitch from accel & steering
    const rollAmt = clamp(-this.steerAngle * Math.abs(this.speed) * 0.004, -0.05, 0.05);
    const pitchAmt = clamp(this.accelSmoothed * 0.006, -0.04, 0.04);
    this.bodyRollNode.rotation.z = rollAmt;
    this.bodyRollNode.rotation.x = -pitchAmt;
    for (const p of this.frontWheelPivots) p.rotation.y = this.steerAngle;
    for (const s of this.wheelSpinners) s.rotation.x = this.wheelSpin;
    for (const s of this.trailerSpinners) s.rotation.x = this.trailerWheelSpin;

    const h = this.hitch();
    this.trailerRoot.position.set(h.x, 0.12, h.z);
    this.trailerRoot.rotation.y = this.trailerYaw;
    this.trailerRoot.rotation.z = clamp(-wrapAngle(this.yaw - this.trailerYaw) * Math.abs(this.trailerSpeed) * 0.002, -0.04, 0.04);
  }

  setCabVisible(v: boolean) {
    this.cabGroup.setEnabled(v);
  }

  telemetry(): TruckTelemetry {
    const kmh = this.speed * 3.6;
    const absKmh = Math.abs(kmh);
    let gear = "N";
    if (this.speed < -0.3) gear = "R";
    else if (absKmh <= 12) gear = this.speed > 0.3 || absKmh > 1 ? "1" : "N";
    else if (absKmh <= 28) gear = "2";
    else if (absKmh <= 48) gear = "3";
    else if (absKmh <= 68) gear = "4";
    else if (absKmh <= 88) gear = "5";
    else gear = "6";
    const bandRanges: Record<string, [number, number]> = { "1": [0, 12], "2": [12, 28], "3": [28, 48], "4": [48, 68], "5": [68, 88], "6": [88, 110], R: [0, 25], N: [0, 1] };
    const [lo, hi] = bandRanges[gear] ?? [0, 100];
    const frac = clamp((absKmh - lo) / Math.max(1, hi - lo), 0, 1);
    const rpm = Math.round(650 + frac * 1450 + (gear === "N" ? 250 : 0));
    return {
      speed: this.speed, speedKmh: kmh, rpm, gear,
      steeringAngle: this.steerAngle, heading: this.yaw, trailerHeading: this.trailerYaw,
      x: this.x, z: this.z, trailerX: this.trailerX, trailerZ: this.trailerZ,
      offroad: this.offroad, wrongWay: this.wrongWay,
      jackknife: Math.abs(wrapAngle(this.yaw - this.trailerYaw)),
      hitSomething: this.hitSomething, knockedCone: this.knockedConeFlag,
    };
  }
}

export function clamp(v: number, lo: number, hi: number): number { return Math.max(lo, Math.min(hi, v)); }
export function wrapAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}
