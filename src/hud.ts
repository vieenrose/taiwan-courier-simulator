import type { World } from "./world";
import type { JobState } from "./jobs";
import { keyLabel, type ProfileData, type Keybinds } from "./profile";

export interface HudSettingsHandlers {
  onVolume(v: number): void;
  onMuted(m: boolean): void;
  onDefaultCamera(m: string): void;
  onLowfx(v: boolean): void;
  onQuality(q: "low" | "medium" | "high"): void;
  onShowFps(v: boolean): void;
  onResetProfile(): void;
  onPhoto(): void;
  onSnapshot(): void;
  onCaptureStart(action: keyof Keybinds | null): void;
}

export const BIND_ACTIONS: { id: keyof Keybinds; label: string }[] = [
  { id: "throttle", label: "油門 Throttle" },
  { id: "brake", label: "煞車 / 倒車 Brake · Reverse" },
  { id: "steerLeft", label: "左轉 Steer left" },
  { id: "steerRight", label: "右轉 Steer right" },
  { id: "handbrake", label: "手煞車 Handbrake" },
  { id: "interact", label: "確認 / 服務 Interact (hold for fuel/repair/rest)" },
  { id: "camera", label: "鏡頭 Camera" },
  { id: "pause", label: "暫停 Pause" },
  { id: "reset", label: "重置到馬路 Reset to road" },
  { id: "horn", label: "喇叭 Horn" },
  { id: "mute", label: "引擎聲開關 Mute" },
  { id: "photo", label: "照片模式 Photo mode" },
];

export interface TouchInput { left: boolean; right: boolean; up: boolean; down: boolean; handbrake: boolean }
export interface HudSnapshot {
  speedKmh: number; gear: string; rpm: number;
  money: number;
  job: JobState;
  targetX: number; targetZ: number;
  truckX: number; truckZ: number; truckYaw: number;
  distanceKmShown: number;
  offroad: boolean; wrongWay: boolean; hit: boolean;
  loadingProgress: number; // 0..1, 0 = not loading
  prompt: string;
  cameraMode: string;
  // Phase-1 sim cluster (optional for backwards compatibility)
  fuelLitres?: number; fuelCapacityLitres?: number;
  truckDamagePct?: number; fatiguePct?: number; cargoDamagePct?: number;
}

const CSS = `
#tts-ui{position:fixed;inset:0;pointer-events:none;font-family:system-ui,-apple-system,"Noto Sans TC","Microsoft JhengHei",sans-serif;color:#fff;z-index:10}
#tts-ui .panel{background:rgba(10,22,32,.72);border:1px solid rgba(255,255,255,.18);border-radius:12px;backdrop-filter:blur(6px);box-shadow:0 4px 18px rgba(0,0,0,.35)}
#jobPanel{position:absolute;top:14px;left:14px;padding:10px 14px;max-width:330px}
#jobPhase{font-size:13px;letter-spacing:.08em;color:#8fd6a0;font-weight:700}
#jobTitle{font-size:19px;font-weight:800;margin:2px 0}
#jobSub{font-size:13px;opacity:.92;line-height:1.45}
#jobDist{font-size:13px;color:#ffd98a;font-weight:700;margin-top:2px}
#arrowWrap{display:flex;align-items:center;gap:8px;margin-top:6px;font-size:22px}
#navArrow{display:inline-block;color:#ffb347;transition:transform .08s linear;text-shadow:0 0 8px rgba(255,160,40,.8)}
#moneyPanel{position:absolute;top:14px;right:14px;padding:8px 12px;text-align:right}
#money{font-size:21px;font-weight:800;color:#ffd98a}
#minimap{position:absolute;top:74px;right:14px;border-radius:12px;border:1px solid rgba(255,255,255,.25);background:rgba(8,30,20,.78)}
#dash{position:absolute;right:16px;bottom:16px;padding:12px 18px;text-align:right;min-width:170px}
#speed{font-size:44px;font-weight:900;line-height:1}
#speedUnit{font-size:14px;opacity:.8;font-weight:600}
#gearRow{font-size:15px;margin-top:3px;color:#bcd6f5;font-weight:700}
#rpmBarWrap{height:8px;background:rgba(255,255,255,.15);border-radius:4px;margin-top:8px;overflow:hidden}
#rpmBar{height:100%;width:20%;background:linear-gradient(90deg,#3fae5a,#e8c832,#d8452e);transition:width .1s}
#camMode{font-size:11px;opacity:.75;margin-top:5px}
#fuelRow,#fatigueRow{display:flex;align-items:center;gap:7px;font-size:12px;margin-top:7px;color:#d7e6f5}
#fuelBarWrap,#fatigueBarWrap{flex:1;height:6px;background:rgba(255,255,255,.15);border-radius:3px;overflow:hidden}
#fuelBar{height:100%;background:#4ade80;width:100%}
#fuelBar.low{background:#e8452e}
#fatigueBar{height:100%;background:#7a9a5a;width:0%}
#dmgRow{font-size:12px;margin-top:5px;color:#ffb347;font-weight:700}
#fatigueVignette{position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 140px 40px rgba(10,5,2,.92);opacity:0}
#centerMsg{position:absolute;left:50%;top:16%;transform:translateX(-50%);font-size:22px;font-weight:800;text-align:center;text-shadow:0 2px 10px rgba(0,0,0,.7);max-width:80vw}
#prompt{position:absolute;left:50%;bottom:21%;transform:translateX(-50%);font-size:17px;font-weight:700;background:rgba(10,22,32,.75);padding:8px 16px;border-radius:10px;border:1px solid rgba(255,255,255,.2)}
#warn{position:absolute;left:50%;bottom:30%;transform:translateX(-50%);font-size:19px;font-weight:900;color:#ff6b5e;text-shadow:0 2px 8px #000;letter-spacing:.05em}
#loadWrap{position:absolute;left:50%;bottom:15%;transform:translateX(-50%);width:260px;height:14px;background:rgba(0,0,0,.5);border:1px solid rgba(255,255,255,.4);border-radius:8px;overflow:hidden;display:none}
#loadBar{height:100%;background:#4ade80;width:0%}
#toast{position:absolute;left:50%;top:64px;transform:translateX(-50%);font-size:16px;font-weight:700;padding:9px 18px;border-radius:10px;background:rgba(10,30,20,.85);border:1px solid rgba(120,255,170,.5);opacity:0;transition:opacity .25s;max-width:86vw;text-align:center}
#toast.warn{background:rgba(50,18,10,.88);border-color:rgba(255,140,90,.6)}
#startScreen{position:absolute;inset:0;background:linear-gradient(180deg,rgba(6,18,28,.55),rgba(6,18,28,.82));display:flex;align-items:center;justify-content:center;pointer-events:auto}
#startCard{max-width:640px;width:92vw;padding:28px 34px;text-align:center;background:rgba(9,22,34,.88);border:1px solid rgba(255,255,255,.22);border-radius:18px;box-shadow:0 12px 44px rgba(0,0,0,.55)}
#startCard h1{margin:0 0 4px;font-size:38px;letter-spacing:.02em}
#startCard h2{margin:0 0 12px;font-size:17px;color:#8fd6a0;font-weight:600}
#startCard p{font-size:14.5px;line-height:1.6;opacity:.95}
#controlsGrid{display:grid;grid-template-columns:auto auto;gap:4px 18px;justify-content:center;text-align:left;font-size:13.5px;margin:14px auto 18px;width:fit-content}
#controlsGrid b{color:#ffd98a;font-family:ui-monospace,monospace}
.bigBtn{pointer-events:auto;background:#1d8a4a;color:#fff;border:2px solid #57d68a;font-size:19px;font-weight:800;padding:12px 42px;border-radius:12px;cursor:pointer}
.bigBtn:hover{background:#27a856}
#summary{position:absolute;inset:0;display:none;align-items:center;justify-content:center;pointer-events:auto;background:rgba(4,12,8,.45)}
#summaryCard{padding:26px 36px;text-align:center;background:rgba(9,26,18,.92);border:1px solid rgba(120,255,170,.45);border-radius:16px;min-width:320px}
#summaryCard h2{margin:0 0 6px;color:#8fd6a0}
#paused{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(4,10,16,.55);overflow-y:auto;padding:14px 0}
#settingsCard{pointer-events:auto;padding:18px 24px;width:min(560px,94vw);max-height:94vh;overflow-y:auto;font-size:14px}
#settingsCard h2{margin:0 0 4px;font-size:22px;text-align:center}
#settingsCard h3{margin:14px 0 6px;font-size:14px;color:#8fd6a0;letter-spacing:.06em}
.setRow{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:7px 0}
.setRow label{opacity:.95}
.setRow input[type=range]{width:170px;accent-color:#57d68a}
.setRow select{background:#12283a;color:#fff;border:1px solid rgba(255,255,255,.3);border-radius:6px;padding:4px 8px}
.setRow input[type=checkbox]{width:19px;height:19px;accent-color:#57d68a}
#profileSummary{text-align:center;color:#ffd98a;font-weight:700;font-size:14px;margin:4px 0 2px}
#lowfxNote{font-size:12px;color:#ffb347;min-height:16px;margin-top:2px}
.bindGrid{display:grid;grid-template-columns:1fr auto;gap:5px 12px;align-items:center}
.bindBtn{pointer-events:auto;background:#12283a;color:#ffd98a;border:1px solid rgba(255,255,255,.35);border-radius:7px;padding:5px 12px;font-family:ui-monospace,monospace;font-weight:800;cursor:pointer;min-width:96px}
.bindBtn:hover{border-color:#57d68a}
.bindBtn.capturing{background:#7a4a12;color:#fff;border-color:#ffb347;animation:bindPulse 1s infinite alternate}
@keyframes bindPulse{from{opacity:.75}to{opacity:1}}
.setBtn{pointer-events:auto;background:#1d8a4a;color:#fff;border:2px solid #57d68a;font-size:14px;font-weight:800;padding:8px 16px;border-radius:10px;cursor:pointer}
.setBtn:hover{background:#27a856}
.setBtn.danger{background:#8a2a1d;border-color:#ff8a75}
.setBtnRow{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:14px}
#fpsCounter{position:absolute;top:10px;left:50%;transform:translateX(-50%);font-family:ui-monospace,monospace;font-size:12px;font-weight:700;background:rgba(8,14,20,.65);padding:3px 10px;border-radius:8px;display:none}
#photoBar{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);display:none;gap:10px;pointer-events:auto;background:rgba(10,22,32,.8);border:1px solid rgba(255,255,255,.25);border-radius:12px;padding:9px 14px;align-items:center;font-size:13px}
#tts-ui.photo #photoBar{display:flex}
#tts-ui.photo #jobPanel,#tts-ui.photo #moneyPanel,#tts-ui.photo #minimap,#tts-ui.photo #dash,#tts-ui.photo #prompt,#tts-ui.photo #toast,#tts-ui.photo #warn,#tts-ui.photo #centerMsg,#tts-ui.photo #loadWrap,#tts-ui.photo #touch,#tts-ui.photo #fpsCounter,#tts-ui.photo #paused,#tts-ui.photo #fatigueVignette{display:none !important}
#touch{position:absolute;inset:auto 0 0 0;display:none;justify-content:space-between;padding:0 10px 84px;pointer-events:none}
#tts-ui:not(.started) #jobPanel,#tts-ui:not(.started) #moneyPanel,#tts-ui:not(.started) #minimap,#tts-ui:not(.started) #dash,#tts-ui:not(.started) #touch{display:none !important}
#touch .cluster{display:flex;gap:10px;pointer-events:none}
.tbtn{pointer-events:auto;width:62px;height:62px;border-radius:50%;background:rgba(255,255,255,.16);border:2px solid rgba(255,255,255,.45);color:#fff;font-size:24px;font-weight:900;display:flex;align-items:center;justify-content:center;user-select:none;-webkit-user-select:none;touch-action:none}
.tbtn:active{background:rgba(255,255,255,.35)}
body.tts-touch #touch{display:flex}
body.tts-touch #dash{bottom:158px}
@media (max-width:640px){#jobPanel{max-width:230px}#jobTitle{font-size:15px}#minimap{width:110px;height:100px}#speed{font-size:32px}}
`;

export class Hud {
  root: HTMLDivElement;
  touch: TouchInput = { left: false, right: false, up: false, down: false, handbrake: false };
  private el: Record<string, HTMLElement> = {};
  private miniCtx: CanvasRenderingContext2D | null = null;
  private toastTimer = 0;
  private lastPhase = "";
  onStart: (() => void) | null = null;
  onNextJob: (() => void) | null = null;
  handlers: HudSettingsHandlers | null = null;
  private capturing: keyof Keybinds | null = null;
  private lastProfile: ProfileData | null = null;
  private resetArmed = false;
  private resetTimer = 0;
  private photoMode = false;

  constructor(world: World) {
    const style = document.createElement("style");
    style.textContent = CSS;
    document.head.appendChild(style);

    const root = document.createElement("div");
    root.id = "tts-ui";
    root.innerHTML = `
      <div id="jobPanel" class="panel">
        <div id="jobPhase">前往裝貨區</div>
        <div id="jobTitle">—</div>
        <div id="jobSub">—</div>
        <div id="jobDist">—</div>
        <div id="arrowWrap"><span id="navArrow">▲</span><span id="navLabel" style="font-size:12px;opacity:.85">目的地方向</span></div>
      </div>
      <div id="moneyPanel" class="panel"><div style="font-size:11px;opacity:.8">總收入 EARNINGS</div><div id="money">NT$ 0</div></div>
      <canvas id="minimap" width="190" height="170"></canvas>
      <div id="dash" class="panel">
        <div><span id="speed">0</span> <span id="speedUnit">km/h</span></div>
        <div id="gearRow">排檔 <span id="gear">N</span> · <span id="rpm">650</span> rpm</div>
        <div id="rpmBarWrap"><div id="rpmBar"></div></div>
        <div id="fuelRow"><span>⛽</span><span id="fuelText">350 L</span><div id="fuelBarWrap"><div id="fuelBar"></div></div></div>
        <div id="fatigueRow"><span>😴</span><span id="fatigueText">0%</span><div id="fatigueBarWrap"><div id="fatigueBar"></div></div></div>
        <div id="dmgRow" style="display:none">🔧 <span id="dmgText"></span> · 📦貨損 <span id="cargoDmgText"></span></div>
        <div id="camMode">追逐鏡頭 CHASE (C)</div>
      </div>
      <div id="fatigueVignette"></div>
      <div id="fpsCounter">— FPS</div>
      <div id="photoBar"><span>📸 照片模式</span><button class="setBtn" id="snapshotBtn">⬇ 儲存截圖 Snapshot PNG</button><button class="setBtn" id="photoExitBtn">✕ 離開 (F / Esc)</button></div>
      <div id="centerMsg"></div>
      <div id="warn"></div>
      <div id="prompt" style="display:none"></div>
      <div id="loadWrap"><div id="loadBar"></div></div>
      <div id="toast"></div>
      <div id="touch">
        <div class="cluster"><div class="tbtn" data-k="left">◀</div><div class="tbtn" data-k="right">▶</div></div>
        <div class="cluster"><div class="tbtn" data-k="handbrake" style="font-size:13px">手煞車</div><div class="tbtn" data-k="down">▼</div><div class="tbtn" data-k="up">▲</div></div>
      </div>
      <div id="summary"><div id="summaryCard">
        <h2>✅ 送達完成！DELIVERED</h2>
        <div id="sumCargo" style="font-size:16px"></div>
        <div id="sumPay" style="font-size:30px;font-weight:900;color:#ffd98a;margin:8px 0"></div>
        <div id="sumDetail" style="font-size:13px;opacity:.9"></div>
        <div style="margin-top:16px"><button class="bigBtn" id="nextJobBtn">下一份工作 (Enter)</button></div>
      </div></div>
      <div id="paused"><div id="settingsCard" class="panel">
        <h2>⏸ 暫停 · 設定 PAUSED / SETTINGS</h2>
        <div id="profileSummary">—</div>
        <div class="setRow"><label>🔊 音量 Volume</label><input type="range" id="setVolume" min="0" max="1" step="0.01"></div>
        <div class="setRow"><label>🔇 靜音 Mute</label><input type="checkbox" id="setMuted"></div>
        <div class="setRow"><label>🎥 預設鏡頭 Default camera</label><select id="setCamera"><option value="chase">追逐鏡頭 Chase</option><option value="cab">駕駛艙 Cab</option></select></div>
        <div class="setRow"><label>✨ 低特效 Low FX <span style="opacity:.7;font-size:12px">(legacy path)</span></label><input type="checkbox" id="setLowfx"></div>
        <div class="setRow"><label>🖼 畫質 Graphics quality <span style="opacity:.7;font-size:12px">(套用於下次載入)</span></label><select id="setQuality"><option value="low">低 Low (old lowfx)</option><option value="medium">中 Medium (PBR)</option><option value="high">高 High (+SSAO)</option></select></div>
        <div id="lowfxNote"></div>
        <div class="setRow"><label>📊 FPS 顯示 FPS counter</label><input type="checkbox" id="setShowFps"></div>
        <h3>⌨ 鍵位綁定 KEYBINDINGS <span style="font-weight:400;opacity:.8">— click, then press a key (Esc cancels). Arrow keys always work for driving.</span></h3>
        <div class="bindGrid" id="bindList"></div>
        <div class="setBtnRow"><button class="setBtn" id="photoBtn">📸 照片模式 Photo mode (F)</button><button class="setBtn danger" id="resetProfileBtn">🗑 重置檔案 Reset profile</button></div>
        <div style="text-align:center;margin-top:10px;font-size:13px;opacity:.85">按 P / Esc 繼續 · Resume</div>
      </div></div>
      <div id="startScreen"><div id="startCard">
        <h1>🚛 臺灣貨運模擬器</h1>
        <h2>Taiwan Truck Simulator · 東部海岸公路</h2>
        <p>開著卡車在臺灣東部海岸公路上奔馳：從花蓮、豐濱、成功到臺東，<br>到貨運站裝貨、把貨送到下一個目的地、賺取 NT$！<br>
        Drive the east-coast highway: load up at a depot, deliver to the next town, earn NT$.</p>
        <div id="controlsGrid">
          <b>W / ↑</b><span>油門 Throttle</span>
          <b>S / ↓</b><span>煞車 / 倒車 Brake · Reverse</span>
          <b>A D / ← →</b><span>轉向 Steer (slow is sharper)</span>
          <b>Space</b><span>手煞車 Handbrake</span>
          <b>C</b><span>切換鏡頭 Camera (chase / cab)</span>
          <b>P / Esc</b><span>暫停 Pause</span>
          <b>M</b><span>引擎聲開關 Engine sound</span>
          <b>E / Enter</b><span>確認裝卸貨（停妥時）Interact / Confirm</span>
          <b>R</b><span>重置到馬路上 Reset truck to road</span>
          <b>H</b><span>喇叭 Horn</span>
          <b>F</b><span>照片模式 Photo mode (snapshot in pause menu)</span>
        </div>
        <p style="font-size:12.5px;opacity:.85;margin-top:2px">鍵位、音量、鏡頭偏好會存入本機檔案 (localStorage)；可在暫停選單的設定中改鍵 — Keys/volume/camera prefs persist locally and can be rebound in the pause settings.</p>
        <button class="bigBtn" id="startBtn">▶ 開始駕駛 START</button>
        <div id="padStatus" style="margin-top:10px;font-size:12.5px;color:#9fd8ff">🎮 控制器：鍵盤可直接遊玩 · Xbox / PlayStation 手把即插即用</div>
        <p style="font-size:12.5px;line-height:1.7;margin-top:6px">
          🎮 左搖桿轉向（或方向鍵）· RT/R2 油門 · LT/L2 煞車（停車時按住=倒車）<br>
          A/Cross 確認 · B/Circle 手煞車 · Y/Triangle 鏡頭 · Menu/Options 暫停 · Back/Share 重置到馬路 · L3 喇叭<br>
          <span style="opacity:.75">Gamepad: Left stick steer · RT/R2 throttle · LT/L2 brake/reverse · B/Circle handbrake · A/Cross interact · Y/Triangle camera · Menu pause · Back reset · L3 horn</span>
        </p>
        <p style="font-size:12px;opacity:.7;margin-top:12px">原創粉絲作品風格教學遊戲 · 無任何品牌商標 · Original fan-made style educational game, no brands.</p>
      </div></div>
    `;
    document.body.appendChild(root);
    this.root = root;
    const $ = (id: string) => root.querySelector("#" + id) as HTMLElement;
    for (const id of ["jobPhase","jobTitle","jobSub","jobDist","navArrow","money","speed","gear","rpm","rpmBar","camMode","centerMsg","warn","prompt","loadWrap","loadBar","toast","startScreen","summary","sumCargo","sumPay","sumDetail","paused","padStatus","fpsCounter","profileSummary","lowfxNote","fuelText","fuelBar","fatigueText","fatigueBar","fatigueVignette","dmgRow","dmgText","cargoDmgText"]) {
      this.el[id] = $(id);
    }
    const mini = root.querySelector("#minimap") as HTMLCanvasElement;
    this.miniCtx = mini.getContext("2d");
    this.world = world;

    (root.querySelector("#startBtn") as HTMLButtonElement).addEventListener("click", () => { this.onStart?.(); });
    (root.querySelector("#nextJobBtn") as HTMLButtonElement).addEventListener("click", () => { this.onNextJob?.(); });
    this.wireSettings(root);

    // Optional synthesized start-screen key image (Carbon/Gemini delivery):
    // probed without blocking; applied under a readability gradient only
    // when a real image exists under textures/generated/.
    void (async () => {
      for (const base of ["key-art-taiwan-coast", "key-image", "start-screen", "hero", "start-key"]) {
        for (const ext of ["jpg", "png", "webp"]) {
          const url = `textures/generated/${base}.${ext}`;
          try {
            const res = await fetch(url);
            const ct = res.headers.get("content-type") ?? "";
            if (!res.ok || !ct.startsWith("image/")) continue;
            const screen = this.el.startScreen;
            screen.style.backgroundImage = `linear-gradient(180deg, rgba(6,18,28,.42), rgba(6,18,28,.8)), url("${url}")`;
            screen.style.backgroundSize = "cover";
            screen.style.backgroundPosition = "center";
            console.log(`[TTS] generated key image integrated: ${url}`);
            return;
          } catch { /* procedural gradient stays */ }
        }
      }
    })();

    if ("ontouchstart" in window) document.body.classList.add("tts-touch");
    root.querySelectorAll(".tbtn").forEach((btn) => {
      const key = (btn as HTMLElement).dataset.k as keyof TouchInput;
      const on = (e: Event) => { e.preventDefault(); this.touch[key] = true; };
      const off = (e: Event) => { e.preventDefault(); this.touch[key] = false; };
      btn.addEventListener("pointerdown", on);
      btn.addEventListener("pointerup", off);
      btn.addEventListener("pointerleave", off);
      btn.addEventListener("pointercancel", off);
    });
    void world;
  }

  private world!: World;

  private wireSettings(root: HTMLDivElement) {
    const q = <T extends HTMLElement>(sel: string) => root.querySelector(sel) as T;
    const bindList = q<HTMLDivElement>("#bindList");
    for (const a of BIND_ACTIONS) {
      const lab = document.createElement("span"); lab.textContent = a.label; bindList.appendChild(lab);
      const btn = document.createElement("button"); btn.className = "bindBtn"; btn.id = "bind-" + a.id; btn.type = "button";
      btn.addEventListener("click", () => {
        const next = this.capturing === a.id ? null : a.id;
        this.setCapturing(next);
        this.handlers?.onCaptureStart(next);
      });
      bindList.appendChild(btn);
    }
    q<HTMLInputElement>("#setVolume").addEventListener("input", (e) => this.handlers?.onVolume((e.target as HTMLInputElement).valueAsNumber));
    q<HTMLInputElement>("#setMuted").addEventListener("change", (e) => this.handlers?.onMuted((e.target as HTMLInputElement).checked));
    q<HTMLSelectElement>("#setCamera").addEventListener("change", (e) => this.handlers?.onDefaultCamera((e.target as HTMLSelectElement).value));
    q<HTMLInputElement>("#setLowfx").addEventListener("change", (e) => this.handlers?.onLowfx((e.target as HTMLInputElement).checked));
    q<HTMLSelectElement>("#setQuality").addEventListener("change", (e) => this.handlers?.onQuality((e.target as HTMLSelectElement).value as "low" | "medium" | "high"));
    q<HTMLInputElement>("#setShowFps").addEventListener("change", (e) => this.handlers?.onShowFps((e.target as HTMLInputElement).checked));
    q<HTMLButtonElement>("#photoBtn").addEventListener("click", () => this.handlers?.onPhoto());
    q<HTMLButtonElement>("#photoExitBtn").addEventListener("click", () => this.handlers?.onPhoto());
    q<HTMLButtonElement>("#snapshotBtn").addEventListener("click", () => this.handlers?.onSnapshot());
    const resetBtn = q<HTMLButtonElement>("#resetProfileBtn");
    resetBtn.addEventListener("click", () => {
      if (this.resetArmed) {
        this.resetArmed = false; window.clearTimeout(this.resetTimer);
        resetBtn.textContent = "🗑 重置檔案 Reset profile";
        this.handlers?.onResetProfile();
      } else {
        this.resetArmed = true;
        resetBtn.textContent = "⚠ 再按一次確定重置？Click again to confirm";
        this.resetTimer = window.setTimeout(() => { this.resetArmed = false; resetBtn.textContent = "🗑 重置檔案 Reset profile"; }, 4000);
      }
    });
  }

  refreshSettings(p: ProfileData) {
    this.lastProfile = p;
    const q = <T extends HTMLElement>(sel: string) => this.root.querySelector(sel) as T;
    (q<HTMLInputElement>("#setVolume")).value = String(p.settings.volume);
    (q<HTMLInputElement>("#setMuted")).checked = p.settings.muted;
    (q<HTMLSelectElement>("#setCamera")).value = p.settings.defaultCamera;
    (q<HTMLInputElement>("#setLowfx")).checked = p.settings.lowfx;
    (q<HTMLSelectElement>("#setQuality")).value = p.settings.quality;
    (q<HTMLInputElement>("#setShowFps")).checked = p.settings.showFps;
    this.el.profileSummary.textContent = `NT$ ${Math.round(p.money).toLocaleString()} · 送達 ${p.lifetime.deliveries} 趟 · 里程 ${p.lifetime.totalDistanceKm.toFixed(1)} km · 累計收入 NT$ ${Math.round(p.lifetime.totalEarningsNT).toLocaleString()}`;
    for (const a of BIND_ACTIONS) {
      const btn = this.root.querySelector("#bind-" + a.id) as HTMLButtonElement | null;
      if (!btn) continue;
      const isCap = this.capturing === a.id;
      btn.classList.toggle("capturing", isCap);
      btn.textContent = isCap ? "按任意鍵… (Esc 取消)" : keyLabel(p.keybinds[a.id]);
    }
  }

  setCapturing(action: keyof Keybinds | null) {
    this.capturing = action;
    if (this.lastProfile) this.refreshSettings(this.lastProfile);
  }
  getCapturing() { return this.capturing; }
  setLowfxNote(text: string) { if (this.el.lowfxNote) this.el.lowfxNote.textContent = text; }
  setFps(text: string | null) {
    const el = this.el.fpsCounter;
    el.style.display = text ? "block" : "none";
    if (text) el.textContent = text;
  }
  setPhotoMode(v: boolean) {
    this.photoMode = v;
    this.root.classList.toggle("photo", v);
  }
  isPhotoMode() { return this.photoMode; }

  hideStart() { this.el.startScreen.style.display = "none"; this.root.classList.add("started"); }
  setPadStatus(text: string) { if (this.el.padStatus) this.el.padStatus.textContent = text; }
  showSummary(job: JobState, money: number) {
    this.el.sumCargo.textContent = `${job.cargoZh} · ${job.from.nameZh} → ${job.to.nameZh}`;
    const nt = (v: number) => `NT$ ${Math.round(v).toLocaleString()}`;
    const gross = job.lastGrossPay || job.payment + job.lastBonus;
    const cargoPen = job.lastCargoPenaltyNT;
    const fatPen = job.lastFatiguePenaltyNT;
    const fines = job.lastFinesNT;
    const net = job.lastNetPay || job.lastPayment;
    this.el.sumPay.textContent = net === gross ? nt(net) : `NET ${nt(net)}`;
    const clean = cargoPen === 0 && fatPen === 0 && fines === 0;
    this.el.sumDetail.innerHTML =
      `毛運費 Gross pay：<b>${nt(gross)}</b>（運費 ${nt(job.payment)}${job.lastBonus ? ` + 準時獎金 ${nt(job.lastBonus)}` : ""}）<br>` +
      `貨損扣款 Cargo damage ${job.cargoDamagePct.toFixed(0)}%：-${nt(cargoPen)}<br>` +
      `超速罰款 Speeding fines：-${nt(fines)}<br>` +
      `疲勞扣款 Fatigue penalty：-${nt(fatPen)}<br>` +
      (clean
        ? `<b style="color:#8fd6a0">無扣款 — NET = 毛運費 ✓ No deductions</b><br>`
        : `<b>實領 NET credited：${nt(net)}</b><br>`) +
      `用時 ${Math.round(job.lastTime)} 秒 · 錢包總額 NT$ ${Math.round(money).toLocaleString()}`;
    this.el.summary.style.display = "flex";
    this.el.centerMsg.textContent = "";
  }
  hideSummary() { this.el.summary.style.display = "none"; }
  setPaused(v: boolean) { this.el.paused.style.display = v ? "flex" : "none"; this.el.paused.style.flexDirection = "column"; }

  toast(msg: string, kind: "info" | "good" | "warn" = "info") {
    const t = this.el.toast;
    t.textContent = msg;
    t.className = kind === "warn" ? "warn" : "";
    t.id = "toast";
    t.style.opacity = "1";
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { t.style.opacity = "0"; }, 3600);
  }

  update(s: HudSnapshot) {
    this.el.speed.textContent = String(Math.round(Math.abs(s.speedKmh)));
    this.el.gear.textContent = s.gear;
    this.el.rpm.textContent = String(s.rpm);
    this.el.rpmBar.style.width = `${Math.min(100, ((s.rpm - 500) / 2000) * 100)}%`;
    this.el.money.textContent = `NT$ ${s.money.toLocaleString()}`;
    this.el.camMode.textContent = s.cameraMode === "cab" ? "駕駛艙鏡頭 CAB (C)" : "追逐鏡頭 CHASE (C)";
    // Phase-1 sim cluster: fuel litres + bar, thin fatigue bar, damage line
    if (s.fuelLitres !== undefined) {
      const cap = s.fuelCapacityLitres ?? 350;
      const pct = Math.max(0, Math.min(100, (s.fuelLitres / cap) * 100));
      this.el.fuelText.textContent = `${Math.round(s.fuelLitres)} L · ${Math.round(pct)}%`;
      this.el.fuelBar.style.width = `${pct}%`;
      this.el.fuelBar.className = pct < 15 ? "low" : "";
    }
    if (s.fatiguePct !== undefined) {
      const f = Math.max(0, Math.min(100, s.fatiguePct));
      this.el.fatigueText.textContent = `${Math.round(f)}%`;
      this.el.fatigueBar.style.width = `${f}%`;
      this.el.fatigueBar.style.background = f >= 80 ? "#b0552e" : f >= 50 ? "#c9a227" : "#7a9a5a";
      // subtle pulsing vignette only at high fatigue
      this.el.fatigueVignette.style.opacity = f >= 80 ? String(0.38 + 0.22 * Math.sin(Date.now() / 420)) : "0";
    }
    const dmg = s.truckDamagePct ?? 0, cdmg = s.cargoDamagePct ?? 0;
    if (dmg > 0.05 || cdmg > 0.05) {
      this.el.dmgRow.style.display = "block";
      this.el.dmgText.textContent = `車損 ${dmg.toFixed(1)}%`;
      this.el.cargoDmgText.textContent = `${cdmg.toFixed(1)}%`;
    } else {
      this.el.dmgRow.style.display = "none";
    }

    const job = s.job;
    const phaseKey = job.phase + job.cargoZh + job.from.id + job.to.id;
    if (phaseKey !== this.lastPhase) {
      this.lastPhase = phaseKey;
      const phaseZh: Record<string, string> = {
        toPickup: "📦 前往裝貨區 — GET CARGO",
        loading: "裝貨中 LOADING",
        toDeliver: "🚚 運送中 — DELIVER",
        unloading: "卸貨中 UNLOADING",
        summary: "✅ 已送達 DELIVERED",
      };
      this.el.jobPhase.textContent = phaseZh[job.phase] ?? job.phase;
      this.el.jobTitle.textContent = `${job.cargoZh}（${job.cargoEn}）`;
      this.el.jobSub.textContent = job.phase === "summary"
        ? `${job.from.nameZh} → ${job.to.nameZh} 完成！`
        : `從 ${job.from.nameZh} 運往 ${job.to.nameZh}`;
    }
    if (job.phase === "summary") {
      this.el.jobDist.textContent = `已賺 NT$ ${job.lastPayment.toLocaleString()} — 按 Enter 接下一份工作`;
    } else if (s.loadingProgress > 0) {
      this.el.jobDist.textContent = job.phase === "toPickup" ? "裝貨中… Loading cargo" : "卸貨中… Unloading";
    } else {
      this.el.jobDist.textContent = `距離 ${s.distanceKmShown.toFixed(1)} km · 酬勞 NT$ ${job.payment.toLocaleString()}`;
    }

    // navigation arrow: bearing to target relative to truck heading, screen space
    const dx = s.targetX - s.truckX, dz = s.targetZ - s.truckZ;
    const bearing = Math.atan2(dx, dz);
    let rel = bearing - s.truckYaw;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    // Positive yaw = truck's left on screen (see truck.ts), so right on screen = -rel.
    this.el.navArrow.style.transform = `rotate(${-rel * 180 / Math.PI}deg)`;

    // warnings / prompts
    let warn = "";
    if (s.wrongWay && Math.abs(s.speedKmh) > 8) warn = "⚠ 逆向行駛 WRONG WAY";
    else if (s.offroad && Math.abs(s.speedKmh) > 2) warn = "⚠ 越野 Off-road — 回到馬路上！";
    else if (s.hit) warn = "💥 碰撞！";
    this.el.warn.textContent = warn;
    this.el.prompt.style.display = s.prompt ? "block" : "none";
    this.el.prompt.textContent = s.prompt;
    if (s.loadingProgress > 0) {
      this.el.loadWrap.style.display = "block";
      this.el.loadBar.style.width = `${Math.round(s.loadingProgress * 100)}%`;
    } else {
      this.el.loadWrap.style.display = "none";
    }
    this.drawMinimap(s);
  }

  private drawMinimap(s: HudSnapshot) {
    const ctx = this.miniCtx; if (!ctx) return;
    const W = 190, H = 170;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "rgba(10,40,24,0.9)";
    ctx.fillRect(0, 0, W, H);
    // ocean east strip (right side of map: +X is right)
    ctx.fillStyle = "rgba(30,110,170,0.85)";
    const mapX = (x: number) => ((x + 280) / 580) * W;
    const mapZ = (z: number) => ((z + 300) / 600) * H;
    ctx.fillRect(mapX(262), 0, W - mapX(262), H);
    // road loop
    ctx.strokeStyle = "rgba(255,255,255,0.75)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    const samples272 = this.world.samples;
    for (let i = 0; i < samples272.length; i += 6) {
      const p = samples272[i];
      const mx = mapX(p.x), my = mapZ(p.z);
      if (i === 0) ctx.moveTo(mx, my); else ctx.lineTo(mx, my);
    }
    ctx.closePath(); ctx.stroke();
    // depots
    for (const d of this.world.depots) {
      const isTarget = s.job.targetDepot.id === d.id && s.job.phase !== "summary";
      ctx.fillStyle = isTarget ? "#ffb347" : "#9fd8ff";
      ctx.beginPath();
      ctx.arc(mapX(d.zoneCenter.x), mapZ(d.zoneCenter.z), isTarget ? 5 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      if (isTarget) {
        ctx.strokeStyle = "#ffd98a"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(mapX(d.zoneCenter.x), mapZ(d.zoneCenter.z), 8 + Math.sin(Date.now() / 180) * 1.5, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.font = "9px sans-serif"; ctx.textAlign = "center";
      ctx.fillText(d.nameZh, mapX(d.zoneCenter.x), mapZ(d.zoneCenter.z) - 7);
    }
    // truck triangle pointing heading
    const tx = mapX(s.truckX), ty = mapZ(s.truckZ);
    ctx.save();
    ctx.translate(tx, ty);
    // map: +X right, +Z down. Heading yaw: fwd=(sin,cos) in (x,z) -> screen (sin, cos) with y down = z.
    ctx.rotate(Math.atan2(Math.sin(s.truckYaw), Math.cos(s.truckYaw)) + Math.PI / 2 - Math.PI / 2);
    // canvas rotate clockwise positive; heading angle on map measured from +y(down) axis toward +x:
    ctx.restore();
    ctx.save();
    ctx.translate(tx, ty);
    const ang = Math.atan2(Math.sin(s.truckYaw), -Math.cos(s.truckYaw));
    ctx.rotate(ang);
    ctx.fillStyle = "#ff5040";
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(4.2, 5); ctx.lineTo(-4.2, 5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}
