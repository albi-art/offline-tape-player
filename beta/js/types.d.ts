// Zero-runtime ambient type definitions for Offline Tape Player (beta).
// Used by JSDoc // @ts-check across beta/js/**/*.js via beta/jsconfig.json.

interface TimerBag {
  set(key: string, fn: () => void, ms: number): number;
  setInterval(key: string, fn: () => void, ms: number): number;
  clear(key: string): void;
  has(key: string): boolean;
  clearAll(): void;
}

interface Track {
  id: string;
  name: string;
  file: File;
  duration: number;
}

interface TrackProgress {
  t: number;
  a: boolean;
}

interface InitSnapshot {
  ts: number;
  active_track: string | null;
  tracks: Record<string, number>;
  m?: string;
  f?: string;
}

interface SessionSnapshot extends InitSnapshot {
  b64: string;
}

interface AmbientLayerState {
  on: boolean;
  vol: number;
}

interface AppState {
  tracks: Track[];
  trackIndexById: Record<string, number>;
  curIdx: number;
  aboutMdText: string | null;
  progressCache: Record<string, TrackProgress>;
  activeTrackId: string | null;
  activeTrackOffset: number;
  curSpeed: number;
  curVolume: number;
  preMuteVol: number;
  isMuted: boolean;
  mode: number;
  shuffleOn: boolean;
  radioOn: boolean;
  loopOn: boolean;
  radioPausedAtMs: number;
  chimeOn: boolean;
  bgNoiseOn: boolean;
  bgNoiseVol: number;
  ambient: {
    purr: AmbientLayerState;
    fire: AmbientLayerState;
  };
  spatialMode: number;
  audioBalance: number;
  eqX: number;
  eqY: number;
  minimalView: boolean;
  uiHidden: boolean;
  appClean: boolean;
  minimalPinned: boolean;
  initClockPref: boolean;
  initCalPref: boolean;
  initOneHandPref: boolean;
  obsidian?: { note: string; heading: string; empty?: boolean } | null;
  savedTimerNotes?: string[];
  fadingToPause: boolean;
  initSnapshot: InitSnapshot | null;
  serverClockOffsetMs: number;
  radioOffsetMs: number;
  seeking: boolean;
  curDisplayedPos: number;
  lastCurLabel: string;
  curTimeHovering: boolean;
  curTimePinned: boolean;
  durHovering: boolean;
  durPinned: boolean;
  pickingFolder: boolean;
  applyingFolder: boolean;
  plExpanded: boolean;
  hideInactive: boolean;
  sleepEndMs: number;
  sleepTotalMs: number;
  sleepPreset: string;
  sleepEndOfTrack: boolean;
  sleepWaitReturn: boolean;
  bgColorHue: number | string | null;
  bgLastColorHue: number | null;
  _bgMode: 'color' | 'black' | 'custom' | 'folder' | 'lamp';
  bgMode: 'color' | 'black' | 'custom' | 'folder' | 'lamp';
  bgCustomImageUrl: string | null;
  bgFolderImageUrl: string | null;
}

interface AppContext {
  el: Record<string, any>;
  ICONS: Record<string, string>;
  KEYS: Record<string, string>;
  ALLOWED_EXTS: Set<string>;
  MODES: { MODE_NORMAL: number; MODE_RANDOM_PLUS: number; MODE_RADIO: number };
  state: AppState;
  ui: {
    setTip(target: Element | null | undefined, text: string): void;
    hideTooltip(): void;
    showToast(msg: string, ms?: number, opts?: { isReplay?: boolean; recallable?: boolean }): void;
    replayLastToast?(): boolean;
    onToastHostVisible?(): void;
    showTimerNoteToast?(...args: any[]): void;
    showTtsToast?(...args: any[]): void;
    hideTtsToast?(): void;
    syncBgImageUI?(): void;
    syncBgColor?(): void;
    setBgMode?(mode: 'color' | 'black' | 'custom' | 'folder' | 'lamp', persist?: boolean): void;
    suspendLampWakeLock?(): void;
    setLampLevel?(level: number, opts?: { suspendWakeLock?: boolean }): void;
  };
  sound?: any;
  timers?: any;
  clock?: any;
  tts?: any;
  jam?: any;
  playlist?: any;
  modes?: any;
  player?: any;
  gestures?: any;
  library?: any;
  obsidian?: any;
  setSheets?(plOpen: boolean, aboutOpen: boolean): void;
}

interface JamState {
  open: boolean;
  tabHidden: boolean;
  hotkeysOpen: boolean;
  keyId: string;
  melodyTimbre: string;
  lastMelodyTimbre: string;
  randomTimbre: string | null;
  soloMotif: any;
  curatedMotifIdx: number;
  motifMode: 'curated' | 'random';
  motifCreatedAtMs: number;
  toolsUnlocked: boolean;
  activePanel: string | null;
  drumPreset: string;
  lastActiveDrumPreset: string;
  rhythmPattern: string;
  accompPresetIdx: number;
  accompEnabled: boolean;
  accompPattern: string;
  bassEnabled: boolean;
  bassPattern: string;
  beatsPerCell: number;
  grid: Array<string | null>;
  xyX: number;
  xyY: number;
  autoSoloActive: boolean;
  bpm: number;
  bpmRevealed: boolean;
  tempoAutoStarted: boolean;
  padDrumsAutoStarted: boolean;
  masterVolume: number;
  spatialMode: number;
  groovePaused: boolean;
  notesHidden: boolean;
  currentBar: number;
  popoverCellIdx: number;
}

interface JamDomRefs {
  xyCanvasEl: HTMLCanvasElement | null;
  xyWrapEl: HTMLElement | null;
  centerBtnEl: HTMLElement | null;
  rateBtnEl: HTMLElement | null;
  bpmFlashEl: HTMLElement | null;
  sandRingEl: SVGSVGElement | null;
  sandGrainEls: Element[];
  unlockBarEl: HTMLElement | null;
  drumsBtnEl: HTMLElement | null;
  grooveToggleWrapEl: HTMLElement | null;
  grooveToggleBtnEl: HTMLElement | null;
  stopRingFillEl: HTMLElement | null;
  stopTimerReadoutEl: HTMLElement | null;
  stopCordEl: HTMLElement | null;
  stopCordLineEl: HTMLElement | null;
  stopCordValEl: HTMLElement | null;
  bassBtnEl: HTMLElement | null;
  accompBtnEl: HTMLElement | null;
  timelineStripEl: HTMLElement | null;
  drumsWrapEl: HTMLElement | null;
  bassWrapEl: HTMLElement | null;
  accompWrapEl: HTMLElement | null;
  drumsPanelEl: HTMLElement | null;
  bassPanelEl: HTMLElement | null;
  accompPanelEl: HTMLElement | null;
  ambientWrapEl: HTMLElement | null;
  ambientBtnEl: HTMLElement | null;
  zenBtnEl: HTMLElement | null;
  ambientPanelEl: HTMLElement | null;
  spatialWrapEl: HTMLElement | null;
  masterVolPopEl: HTMLElement | null;
  volFillEl: HTMLElement | null;
  spatialBtnEl: HTMLElement | null;
  chordPopoverEl: HTMLElement | null;
  motifNextBtnEl: HTMLElement | null;
  motifRingEl: SVGSVGElement | null;
  motifDotEl: Element | null;
  exitSummaryEl: HTMLElement | null;
  exitSummaryTimeEl: HTMLElement | null;
  randTimbreBtnEl: HTMLElement | null;
  hotkeysModalEl: HTMLElement | null;
  hotkeysBtnEl: HTMLElement | null;
  hotkeysKeysIcoEl: HTMLElement | null;
  hotkeysTouchIcoEl: HTMLElement | null;
  hotkeysTitleEl: HTMLElement | null;
  hotkeysGridEl: HTMLElement | null;
  keyBtns: Element[];
  timbreBtns: Element[];
  patBtns: Element[];
  bassPatBtns: Element[];
  accompPatBtns: Element[];
  ambBtns: Element[];
}

interface TapeBetaNamespace {
  ALLOWED_EXTS?: Set<string>;
  utils: any;
  session: any;
  markdown: any;
  cassette: any;
  ui: any;
  obsidian: any;
  ambientSynth: any;
  keepalive: any;
  eq: any;
  spatial: any;
  sound: any;
  timers: any;
  clockMeditation: any;
  clockAlarm: any;
  clock: any;
  tts?: any;
  jamAudio?: any;
  jamTheory?: any;
  jamPatterns?: any;
  jamSynth?: any;
  jamView?: any;
  jamPad?: any;
  jamSession?: any;
  jamZen?: any;
  jamEvents?: any;
  jam?: any;
  playlist: any;
  modes: any;
  player: any;
  gestures: any;
  libraryStorage: any;
  librarySession: any;
  library: any;
  hotkeys: any;
  bgGestures: any;
  mediaEvents: any;
  shareIO: any;
  events: any;
}

interface Window {
  TapeBeta: TapeBetaNamespace;
}
