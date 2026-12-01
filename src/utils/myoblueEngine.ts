import { useEffect, useState } from 'react';
import type { LiveHardwarePacket, MyoBlueGuiConfig } from '../types';

/**
 * ELEMYO MYOblue-GUI v1.2.2 Reference Engine
 * Based on https://github.com/ELEMYO/MYOBLUE-GUI (MIT License)
 *
 * Hardware & Framing constants:
 * - Sampling rate: 1000 Hz (dt = 0.001 s)
 * - USB Receiver Serial baud rate: 1,000,000 baud (1 Mbps)
 * - 14-bit ADC midpoint: 8192 (range 0..16383)
 * - Conversion to uV: (raw - 8192) * 0.30517578125  [(2.5 / 16384.0) * 2000]
 * - Frame length: 246 bytes ([0xFF, 0xFF, sensorId(1..8), msgNum[3], batt[2], 119*uint16 LE])
 * - Battery voltage: ((b6 | (b7 << 8)) / 16384) * 0.6 * 6 * 2  (green > 2.5V, red <= 2.5V)
 */

export const MYOBLUE_SAMPLE_RATE_HZ = 1000;
export const MYOBLUE_SERIAL_BAUD = 1000000;
export const MYOBLUE_FRAME_BYTES = 246;
export const MYOBLUE_SAMPLES_PER_FRAME = 119;
export const MYOBLUE_ADC_MIDPOINT = 8192;
export const MYOBLUE_UV_PER_LSB = 0.30517578125; // (2.5 / 16384.0) * 2000
export const MYOBLUE_MAX_SENSORS = 8;

// Exact RGB badge colors from MYOblue_GUI.py line 314
export const MYOBLUE_SENSOR_COLORS: string[] = [
  'rgb(153, 0, 0)',
  'rgb(229, 104, 19)',
  'rgb(221, 180, 10)',
  'rgb(30, 180, 30)',
  'rgb(11, 80, 81)',
  'rgb(29, 160, 191)',
  'rgb(30, 30, 188)',
  'rgb(75, 13, 98)',
];

// Exact defaults from ELEMYO/MYOBLUE-GUI config.ini
export const DEFAULT_MYOBLUE_GUI_CONFIG: MyoBlueGuiConfig = {
  sampleRateHz: 1000,
  sensorsNumber: 2, // 1..8 (config.ini supports up to 8; 2 active by default for CH1/CH2 studio setup)
  rawEmg: true,
  rectification: false,
  envelope: true,
  envelopeSmoothingCoefficient: 0.95,
  rms: true,
  rmsIntervalSec: 0.5,
  bandStopFilter: false,
  bandStopFreqHz: 50,
  bandPassFilter: true,
  bandPassLowHz: 2,
  bandPassHighHz: 480,
  yRangeUv: 2000,
  timeWindowSec: 4,
  selectedFftSensor: 0,
  triggerValuesUv: [100, 100, 100, 100, 100, 100, 100, 100],
};

const STORAGE_KEY = 'etalon_myoblue_gui_config_v1';

export function normalizeMyoBlueConfig(
  partial?: Partial<MyoBlueGuiConfig> | null
): MyoBlueGuiConfig {
  const base = DEFAULT_MYOBLUE_GUI_CONFIG;
  const rawTriggers = Array.isArray(partial?.triggerValuesUv) ? partial!.triggerValuesUv : [];
  const triggerValuesUv = Array.from({ length: MYOBLUE_MAX_SENSORS }, (_, i) => {
    const val = Number(rawTriggers[i]);
    return Number.isFinite(val) ? Math.max(0, Math.min(2500, Math.round(val))) : 100;
  });

  const sensorsNumber = Math.max(
    1,
    Math.min(MYOBLUE_MAX_SENSORS, Math.round(Number(partial?.sensorsNumber ?? base.sensorsNumber) || base.sensorsNumber))
  );
  const rawEmg = typeof partial?.rawEmg === 'boolean' ? partial.rawEmg : base.rawEmg;
  const rectification =
    typeof partial?.rectification === 'boolean'
      ? rawEmg
        ? false
        : partial.rectification
      : base.rectification;

  const bandPassHighHz = Math.max(
    10,
    Math.min(490, Math.round(Number(partial?.bandPassHighHz ?? base.bandPassHighHz) || base.bandPassHighHz))
  );
  const bandPassLowHz = Math.max(
    1,
    Math.min(bandPassHighHz, Math.round(Number(partial?.bandPassLowHz ?? base.bandPassLowHz) || base.bandPassLowHz))
  );

  return {
    sampleRateHz: 1000,
    sensorsNumber,
    rawEmg,
    rectification,
    envelope: typeof partial?.envelope === 'boolean' ? partial.envelope : base.envelope,
    envelopeSmoothingCoefficient: Math.max(
      0,
      Math.min(
        1,
        Number(
          (
            partial?.envelopeSmoothingCoefficient ?? base.envelopeSmoothingCoefficient
          ).toFixed(2)
        )
      )
    ),
    rms: typeof partial?.rms === 'boolean' ? partial.rms : base.rms,
    rmsIntervalSec: Math.max(
      0.01,
      Math.min(10, Number((partial?.rmsIntervalSec ?? base.rmsIntervalSec).toFixed(2)))
    ),
    bandStopFilter:
      typeof partial?.bandStopFilter === 'boolean' ? partial.bandStopFilter : base.bandStopFilter,
    bandStopFreqHz: partial?.bandStopFreqHz === 60 ? 60 : 50,
    bandPassFilter:
      typeof partial?.bandPassFilter === 'boolean' ? partial.bandPassFilter : base.bandPassFilter,
    bandPassLowHz,
    bandPassHighHz,
    yRangeUv: Math.max(
      200,
      Math.min(2500, Math.round(Number(partial?.yRangeUv ?? base.yRangeUv) || base.yRangeUv))
    ),
    timeWindowSec: Math.max(
      1,
      Math.min(10, Math.round(Number(partial?.timeWindowSec ?? base.timeWindowSec) || base.timeWindowSec))
    ),
    selectedFftSensor: Math.max(
      0,
      Math.min(sensorsNumber - 1, Math.round(Number(partial?.selectedFftSensor ?? 0) || 0))
    ),
    triggerValuesUv,
  };
}

export function loadMyoBlueConfig(): MyoBlueGuiConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return normalizeMyoBlueConfig(null);
    return normalizeMyoBlueConfig(JSON.parse(raw) as Partial<MyoBlueGuiConfig>);
  } catch {
    return normalizeMyoBlueConfig(null);
  }
}

export function saveMyoBlueConfig(cfg: MyoBlueGuiConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore quota errors
  }
}

export interface DecodedMyoBlueFrame {
  sensorIndex: number; // 0..7
  msgNum: number;
  batteryV: number;
  batteryPct: number;
  rawAdc: number[];
  samplesUv: number[];
}

export function myoblueBatteryVoltsToPct(volts: number): number {
  if (!Number.isFinite(volts) || volts <= 0) return 0;
  // CR2032/Li-ion range (~2.2V empty .. 3.0V nominal fresh, up to 4.2V on newer revisions)
  if (volts > 3.25) {
    return Math.max(0, Math.min(100, Math.round(((volts - 3.0) / 1.2) * 100)));
  }
  return Math.max(0, Math.min(100, Math.round(((volts - 2.2) / 0.8) * 100)));
}

/**
 * Decodes a single exact 246-byte MYOblue frame starting with [0xFF, 0xFF].
 */
export function parseMyoBlue246Frame(frame: Uint8Array): DecodedMyoBlueFrame | null {
  if (frame.length < MYOBLUE_FRAME_BYTES) return null;
  if (frame[0] !== 0xff || frame[1] !== 0xff) return null;
  const sensorId = frame[2];
  if (sensorId < 1 || sensorId > MYOBLUE_MAX_SENSORS) return null;
  const sensorIndex = sensorId - 1;
  const msgNum = frame[3] | (frame[4] << 8) | (frame[5] << 16);
  const battAdc = frame[6] | (frame[7] << 8);
  const batteryV = Number((((battAdc / 16384) * 0.6 * 6) * 2).toFixed(2));
  const batteryPct = myoblueBatteryVoltsToPct(batteryV);

  const rawAdc = new Array<number>(MYOBLUE_SAMPLES_PER_FRAME);
  const samplesUv = new Array<number>(MYOBLUE_SAMPLES_PER_FRAME);
  for (let i = 0; i < MYOBLUE_SAMPLES_PER_FRAME; i += 1) {
    const off = 8 + i * 2;
    const raw = frame[off] | (frame[off + 1] << 8);
    rawAdc[i] = raw;
    samplesUv[i] = (raw - MYOBLUE_ADC_MIDPOINT) * MYOBLUE_UV_PER_LSB;
  }

  return {
    sensorIndex,
    msgNum,
    batteryV,
    batteryPct,
    rawAdc,
    samplesUv,
  };
}

/**
 * Streaming accumulator that extracts synchronized 246-byte [0xFF, 0xFF, ...] bursts
 * across fragmented Serial / BLE GATT packets.
 */
export class MyoBlueFrameDecoder {
  private buf: Uint8Array = new Uint8Array(0);

  reset() {
    this.buf = new Uint8Array(0);
  }

  push(chunk: Uint8Array): DecodedMyoBlueFrame[] {
    if (!chunk.length) return [];
    const merged = new Uint8Array(this.buf.length + chunk.length);
    merged.set(this.buf, 0);
    merged.set(chunk, this.buf.length);

    const frames: DecodedMyoBlueFrame[] = [];
    let offset = 0;
    while (offset + MYOBLUE_FRAME_BYTES <= merged.length) {
      if (merged[offset] === 0xff && merged[offset + 1] === 0xff) {
        const sensorId = merged[offset + 2];
        if (sensorId >= 1 && sensorId <= MYOBLUE_MAX_SENSORS) {
          const frameSlice = merged.subarray(offset, offset + MYOBLUE_FRAME_BYTES);
          const decoded = parseMyoBlue246Frame(frameSlice);
          if (decoded) {
            frames.push(decoded);
            offset += MYOBLUE_FRAME_BYTES;
            continue;
          }
        }
      }
      offset += 1;
    }

    // Keep trailing tail (up to 512 bytes) starting from last 0xFF 0xFF sync candidate
    let rem = merged.subarray(offset);
    if (rem.length > 512) {
      let syncIdx = -1;
      for (let i = rem.length - 250; i < rem.length - 1; i += 1) {
        if (i >= 0 && rem[i] === 0xff && rem[i + 1] === 0xff) {
          syncIdx = i;
          break;
        }
      }
      rem = syncIdx >= 0 ? rem.subarray(syncIdx) : rem.subarray(rem.length - 245);
    }
    this.buf = new Uint8Array(rem);
    return frames;
  }
}

// ---------- Real-Time Biquad IIR Filters (1000 Hz) ----------

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

class BiquadState {
  z1 = 0;
  z2 = 0;

  reset() {
    this.z1 = 0;
    this.z2 = 0;
  }

  step(x: number, c: BiquadCoeffs): number {
    const y = c.b0 * x + this.z1;
    this.z1 = c.b1 * x - c.a1 * y + this.z2;
    this.z2 = c.b2 * x - c.a2 * y;
    return Number.isFinite(y) ? y : 0;
  }
}

function designHighpassBiquad(fc: number, fs: number, q = Math.SQRT1_2): BiquadCoeffs {
  const clampedFc = Math.max(0.5, Math.min(fs * 0.48, fc));
  const w0 = (2 * Math.PI * clampedFc) / fs;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: ((1 + cosW0) / 2) / a0,
    b1: -(1 + cosW0) / a0,
    b2: ((1 + cosW0) / 2) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function designLowpassBiquad(fc: number, fs: number, q = Math.SQRT1_2): BiquadCoeffs {
  const clampedFc = Math.max(2, Math.min(fs * 0.495, fc));
  const w0 = (2 * Math.PI * clampedFc) / fs;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: ((1 - cosW0) / 2) / a0,
    b1: (1 - cosW0) / a0,
    b2: ((1 - cosW0) / 2) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

function designNotchBiquad(f0: number, bwHz: number, fs: number): BiquadCoeffs {
  const clampedF0 = Math.max(10, Math.min(fs * 0.48, f0));
  const w0 = (2 * Math.PI * clampedF0) / fs;
  const q = Math.max(2, clampedF0 / Math.max(1, bwHz));
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  const a0 = 1 + alpha;
  return {
    b0: 1 / a0,
    b1: (-2 * cosW0) / a0,
    b2: 1 / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha) / a0,
  };
}

// 512-point real Radix-2 FFT for 0..500 Hz Spectral Plot
function computeFft512(samples: Float32Array, sampleCount: number): Float32Array {
  const N = 512;
  const re = new Float32Array(N);
  const im = new Float32Array(N);
  const start = Math.max(0, sampleCount - N);
  const available = Math.min(N, sampleCount);
  const offset = N - available;
  for (let i = 0; i < available; i += 1) {
    // Hann-like edge taper minimal to match MYOblue raw FFT magnitude
    re[offset + i] = samples[start + i];
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 0; i < N; i += 1) {
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
    }
    let m = N >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let size = 2; size <= N; size <<= 1) {
    const half = size >> 1;
    const step = (-2 * Math.PI) / size;
    for (let i = 0; i < N; i += size) {
      for (let k = 0; k < half; k += 1) {
        const angle = step * k;
        const wr = Math.cos(angle);
        const wi = Math.sin(angle);
        const idx1 = i + k;
        const idx2 = idx1 + half;
        const tr = wr * re[idx2] - wi * im[idx2];
        const ti = wr * im[idx2] + wi * re[idx2];
        re[idx2] = re[idx1] - tr;
        im[idx2] = im[idx1] - ti;
        re[idx1] += tr;
        im[idx1] += ti;
      }
    }
  }

  const out = new Float32Array(N / 2);
  for (let k = 0; k < N / 2; k += 1) {
    out[k] = Math.hypot(re[k], im[k]) / N;
  }
  return out;
}

export interface MyoBlueChannelSnapshot {
  sensorIndex: number; // 0..7
  color: string;
  batteryV: number;
  batteryPct: number;
  msgNum: number;
  packetLossCount: number;
  triggerValueUv: number;
  triggerActive: boolean;
  contractionCount: number;
  currentSignalUv: number;
  currentEnvelopeUv: number;
  currentRmsUv: number;
  peakUv: number;
  totalSamples: number;
  // Downsampled series ready for SVG plotting
  signalSeriesUv: number[];
  rectSeriesUv: number[];
  envelopeSeriesUv: number[];
  rmsSeriesUv: number[];
}

export interface MyoBlueRuntimeSnapshot {
  config: MyoBlueGuiConfig;
  paused: boolean;
  recording: boolean;
  recordedRowsCount: number;
  playbackMode: boolean;
  playbackFileName: string;
  playbackProgressPct: number;
  activeModeLabel: string;
  channels: MyoBlueChannelSnapshot[];
  fftBinsHz: number[];
  fftMagnitudes: number[];
  fftDominantHz: number;
  logs: { ts: string; text: string }[];
}

interface ChannelState {
  rawAdcRing: Uint16Array;
  signalRing: Float32Array;
  rectRing: Float32Array;
  envelopeRing: Float32Array;
  rmsRing: Float32Array;
  ringLen: number;
  // Cascade filters
  notchStates: BiquadState[];
  hp1States: BiquadState[];
  bpHpStates: BiquadState[];
  bpLpStates: BiquadState[];
  // 3-stage MovingAverage
  ma: [number, number, number];
  // Sliding RMS sum of squares
  rmsSqSum: number;
  rmsWindowSamples: number[];
  rmsWindowIdx: number;
  rmsWindowCount: number;
  // Telemetry & counters
  batteryV: number;
  batteryPct: number;
  lastMsgNum: number;
  packetLossCount: number;
  contractionCount: number;
  triggerActive: boolean;
  fftSmoothed: Float32Array;
  totalSamples: number;
}

const DISPLAY_RING_CAP = 4000; // 4 sec @ 1000 Hz (also enough for 10s downsampled)

function createChannelState(): ChannelState {
  return {
    rawAdcRing: new Uint16Array(DISPLAY_RING_CAP),
    signalRing: new Float32Array(DISPLAY_RING_CAP),
    rectRing: new Float32Array(DISPLAY_RING_CAP),
    envelopeRing: new Float32Array(DISPLAY_RING_CAP),
    rmsRing: new Float32Array(DISPLAY_RING_CAP),
    ringLen: 0,
    notchStates: [new BiquadState(), new BiquadState(), new BiquadState(), new BiquadState()],
    hp1States: [new BiquadState(), new BiquadState()],
    bpHpStates: [new BiquadState(), new BiquadState()],
    bpLpStates: [new BiquadState(), new BiquadState()],
    ma: [0, 0, 0],
    rmsSqSum: 0,
    rmsWindowSamples: [],
    rmsWindowIdx: 0,
    rmsWindowCount: 0,
    batteryV: 0,
    batteryPct: 0,
    lastMsgNum: 0,
    packetLossCount: 0,
    contractionCount: 0,
    triggerActive: false,
    fftSmoothed: new Float32Array(256),
    totalSamples: 0,
  };
}

function appendRingFloat(ring: Float32Array, len: number, val: number) {
  if (len < ring.length) {
    ring[len] = val;
  } else {
    ring.copyWithin(0, 1);
    ring[ring.length - 1] = val;
  }
}

function appendRingU16(ring: Uint16Array, len: number, val: number) {
  if (len < ring.length) {
    ring[len] = val;
  } else {
    ring.copyWithin(0, 1);
    ring[ring.length - 1] = val;
  }
}

function downsampleSeries(arr: Float32Array, count: number, maxPoints = 240): number[] {
  if (count <= 0) return [];
  const take = Math.min(count, maxPoints);
  const out = new Array<number>(take);
  if (count <= maxPoints) {
    for (let i = 0; i < count; i += 1) out[i] = Number(arr[i].toFixed(1));
    return out;
  }
  const stride = count / maxPoints;
  for (let i = 0; i < maxPoints; i += 1) {
    const start = Math.floor(i * stride);
    const end = Math.min(count, Math.max(start + 1, Math.floor((i + 1) * stride)));
    // Peak-preserving downsample so EMG spikes never disappear
    let best = arr[start];
    let bestAbs = Math.abs(best);
    for (let j = start + 1; j < end; j += 1) {
      const a = Math.abs(arr[j]);
      if (a > bestAbs) {
        bestAbs = a;
        best = arr[j];
      }
    }
    out[i] = Number(best.toFixed(1));
  }
  return out;
}

interface RecordedRow {
  tSec: number;
  rawAdc: number[]; // length 8
  filteredUv: number[]; // length 8
}

class MyoBlueRuntimeManager {
  private config: MyoBlueGuiConfig = loadMyoBlueConfig();
  private channels: ChannelState[] = Array.from({ length: MYOBLUE_MAX_SENSORS }, () => createChannelState());
  private paused = false;
  private recording = false;
  private recordedRows: RecordedRow[] = [];
  private recordStartMs = 0;
  private playbackData: Uint16Array | null = null;
  private playbackFileName = '';
  private playbackCursor = 0;
  private playbackPlaying = false;
  private playbackTimer: ReturnType<typeof setInterval> | null = null;
  private logs: { ts: string; text: string }[] = [
    { ts: new Date().toTimeString().slice(0, 8), text: 'MYOblue-GUI модуль готов (1000 Hz · config.ini применён)' },
  ];
  private listeners = new Set<(snap: MyoBlueRuntimeSnapshot) => void>();
  private notifyTimer: ReturnType<typeof setTimeout> | null = null;
  private activeModeLabel = 'Ожидание сигнала';

  // Cross-window BroadcastChannel sync for 2nd monitor standalone window (?window=myoblue)
  private readonly windowId = `${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`;
  private syncChannel: BroadcastChannel | null = null;
  private isLocalHardwareMaster = false;
  private remoteSnapshot: MyoBlueRuntimeSnapshot | null = null;
  private remoteConnected = false;

  // Cached biquad filter coefficients
  private cachedKey = '';
  private hp1Coeffs: [BiquadCoeffs, BiquadCoeffs] = [
    designHighpassBiquad(1, 1000, 0.5411961),
    designHighpassBiquad(1, 1000, 1.306563),
  ];
  private bpHpCoeffs: [BiquadCoeffs, BiquadCoeffs] = [
    designHighpassBiquad(2, 1000, 0.5411961),
    designHighpassBiquad(2, 1000, 1.306563),
  ];
  private bpLpCoeffs: [BiquadCoeffs, BiquadCoeffs] = [
    designLowpassBiquad(480, 1000, 0.5411961),
    designLowpassBiquad(480, 1000, 1.306563),
  ];
  private notch50Coeffs: BiquadCoeffs[] = [50, 100, 150, 200].map((f) => designNotchBiquad(f, 4, 1000));
  private notch60Coeffs: BiquadCoeffs[] = [60, 120, 180, 240].map((f) => designNotchBiquad(f, 4, 1000));

  constructor() {
    this.rebuildFilterCoeffs();
    this.initBroadcastChannel();
  }

  private initBroadcastChannel() {
    if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
    try {
      const ch = new BroadcastChannel('etalon_myoblue_monitor_v1');
      this.syncChannel = ch;
      ch.onmessage = (ev: MessageEvent) => {
        const msg = ev.data as
          | { kind: 'SNAPSHOT'; senderId: string; snapshot: MyoBlueRuntimeSnapshot }
          | { kind: 'REQUEST_STATE'; senderId: string }
          | { kind: 'CMD'; senderId: string; cmd: string; payload?: unknown }
          | {
              kind: 'EXPORT_DATA';
              senderId: string;
              targetId: string;
              format: 'txt' | 'bin';
              text?: string;
              bytes?: ArrayBuffer;
            };
        if (!msg || msg.senderId === this.windowId) return;

        if (msg.kind === 'REQUEST_STATE') {
          if (this.isLocalHardwareMaster || this.channels.some((c) => c.totalSamples > 0) || this.recordedRows.length > 0) {
            this.postBroadcast({
              kind: 'SNAPSHOT',
              senderId: this.windowId,
              snapshot: this.buildLocalSnapshot(),
            });
          }
          return;
        }

        if (msg.kind === 'SNAPSHOT') {
          if (!this.isLocalHardwareMaster && msg.snapshot) {
            this.remoteConnected = true;
            this.remoteSnapshot = msg.snapshot;
            this.config = normalizeMyoBlueConfig(msg.snapshot.config);
            this.rebuildFilterCoeffs();
            this.listeners.forEach((fn) => fn(msg.snapshot));
          }
          return;
        }

        if (msg.kind === 'CMD') {
          this.applyRemoteCommand(msg.senderId, msg.cmd, msg.payload);
          return;
        }

        if (msg.kind === 'EXPORT_DATA' && msg.targetId === this.windowId) {
          const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
          if (msg.format === 'txt' && typeof msg.text === 'string') {
            this.triggerBlobDownload(
              new Blob([msg.text], { type: 'text/plain;charset=utf-8' }),
              `myoblue_${stamp}.txt`
            );
          } else if (msg.format === 'bin' && msg.bytes) {
            this.triggerBlobDownload(
              new Blob([msg.bytes], { type: 'application/octet-stream' }),
              `myoblue_${stamp}.bin`
            );
          }
        }
      };

      // Ask any open master studio window for its current live state
      this.postBroadcast({ kind: 'REQUEST_STATE', senderId: this.windowId });
    } catch {
      this.syncChannel = null;
    }
  }

  private postBroadcast(payload: unknown) {
    try {
      this.syncChannel?.postMessage(payload);
    } catch {
      // ignore closed channel / serialization error
    }
  }

  private triggerBlobDownload(blob: Blob, filename: string) {
    if (typeof document === 'undefined') return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  private applyRemoteCommand(senderId: string, cmd: string, payload: unknown) {
    switch (cmd) {
      case 'updateConfig':
        this.updateConfig((payload || {}) as Partial<MyoBlueGuiConfig>, true, true);
        break;
      case 'resetConfigToDefaults':
        this.resetConfigToDefaults(true);
        break;
      case 'setPaused':
        this.setPaused(Boolean(payload), true);
        break;
      case 'refresh':
        this.refresh(true);
        break;
      case 'setTriggerValue': {
        const p = (payload || {}) as { sensorIndex?: number; uv?: number };
        if (typeof p.sensorIndex === 'number' && typeof p.uv === 'number') {
          this.setTriggerValue(p.sensorIndex, p.uv, true);
        }
        break;
      }
      case 'resetContractions':
        this.resetContractions(typeof payload === 'number' ? payload : undefined, true);
        break;
      case 'startRecording':
        if (this.isLocalHardwareMaster || !this.remoteConnected) {
          this.startRecording(true);
        }
        break;
      case 'stopRecording':
        if (this.isLocalHardwareMaster || !this.remoteConnected) {
          this.stopRecording(true);
        }
        break;
      case 'stopPlayback':
        if (this.isLocalHardwareMaster || !this.remoteConnected) {
          this.stopPlayback(true);
        }
        break;
      case 'seekPlaybackPct':
        if ((this.isLocalHardwareMaster || !this.remoteConnected) && typeof payload === 'number') {
          this.seekPlaybackPct(payload, true);
        }
        break;
      case 'requestExport': {
        if (!this.isLocalHardwareMaster || this.recordedRows.length === 0) break;
        const fmt = payload === 'bin' ? 'bin' : 'txt';
        if (fmt === 'txt') {
          this.postBroadcast({
            kind: 'EXPORT_DATA',
            senderId: this.windowId,
            targetId: senderId,
            format: 'txt',
            text: this.buildRecordedTxt(),
          });
        } else {
          const bytes = this.buildRecordedBin();
          const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
          this.postBroadcast({
            kind: 'EXPORT_DATA',
            senderId: this.windowId,
            targetId: senderId,
            format: 'bin',
            bytes: buf,
          });
        }
        break;
      }
      default:
        break;
    }
  }

  private rebuildFilterCoeffs() {
    const key = `${this.config.bandPassLowHz}:${this.config.bandPassHighHz}:${this.config.sampleRateHz}`;
    if (key === this.cachedKey) return;
    this.cachedKey = key;
    const fs = this.config.sampleRateHz;
    this.bpHpCoeffs = [
      designHighpassBiquad(this.config.bandPassLowHz, fs, 0.5411961),
      designHighpassBiquad(this.config.bandPassLowHz, fs, 1.306563),
    ];
    this.bpLpCoeffs = [
      designLowpassBiquad(this.config.bandPassHighHz, fs, 0.5411961),
      designLowpassBiquad(this.config.bandPassHighHz, fs, 1.306563),
    ];
  }

  addLog(text: string) {
    const ts = new Date().toTimeString().slice(0, 8);
    this.logs = [{ ts, text }, ...this.logs].slice(0, 40);
    this.scheduleNotify(true);
  }

  getConfig(): MyoBlueGuiConfig {
    return this.config;
  }

  updateConfig(patch: Partial<MyoBlueGuiConfig>, persist = true, fromBroadcast = false) {
    const merged: Partial<MyoBlueGuiConfig> = {
      ...this.config,
      ...patch,
    };
    if (patch.rawEmg === true && patch.rectification === undefined) {
      merged.rectification = false;
    } else if (patch.rectification === true && patch.rawEmg === undefined) {
      merged.rawEmg = false;
    }
    this.config = normalizeMyoBlueConfig(merged);
    this.rebuildFilterCoeffs();
    if (persist) {
      saveMyoBlueConfig(this.config);
    }
    if (!fromBroadcast) {
      this.postBroadcast({ kind: 'CMD', senderId: this.windowId, cmd: 'updateConfig', payload: patch });
    }
    this.scheduleNotify(true);
  }

  resetConfigToDefaults(fromBroadcast = false) {
    this.config = normalizeMyoBlueConfig(DEFAULT_MYOBLUE_GUI_CONFIG);
    this.rebuildFilterCoeffs();
    saveMyoBlueConfig(this.config);
    this.addLog('Настройки сброшены к заводскому config.ini MYOblue-GUI');
    if (!fromBroadcast) {
      this.postBroadcast({ kind: 'CMD', senderId: this.windowId, cmd: 'resetConfigToDefaults' });
    }
    this.scheduleNotify(true);
  }

  setPaused(paused: boolean, fromBroadcast = false) {
    this.paused = paused;
    this.addLog(paused ? 'Пауза отображения графиков (Pause ON)' : 'Возобновление отображения (Pause OFF)');
    if (!fromBroadcast) {
      this.postBroadcast({ kind: 'CMD', senderId: this.windowId, cmd: 'setPaused', payload: paused });
    }
    this.scheduleNotify(true);
  }

  refresh(fromBroadcast = false) {
    this.channels = Array.from({ length: MYOBLUE_MAX_SENSORS }, () => createChannelState());
    if (this.remoteSnapshot) {
      this.remoteSnapshot = {
        ...this.remoteSnapshot,
        channels: this.remoteSnapshot.channels.map((c) => ({
          ...c,
          contractionCount: 0,
          triggerActive: false,
          currentSignalUv: 0,
          currentEnvelopeUv: 0,
          currentRmsUv: 0,
          peakUv: 0,
          signalSeriesUv: [],
          rectSeriesUv: [],
          envelopeSeriesUv: [],
          rmsSeriesUv: [],
        })),
      };
    }
    this.addLog('Буферы и счётчики сокращений очищены (Refresh)');
    if (!fromBroadcast) {
      this.postBroadcast({ kind: 'CMD', senderId: this.windowId, cmd: 'refresh' });
    }
    this.scheduleNotify(true);
  }

  setTriggerValue(sensorIndex: number, uv: number, fromBroadcast = false) {
    if (sensorIndex < 0 || sensorIndex >= MYOBLUE_MAX_SENSORS) return;
    const next = [...this.config.triggerValuesUv];
    next[sensorIndex] = Math.max(0, Math.min(2500, Math.round(uv || 0)));
    this.updateConfig({ triggerValuesUv: next }, true, fromBroadcast);
  }

  resetContractions(sensorIndex?: number, fromBroadcast = false) {
    if (typeof sensorIndex === 'number' && this.channels[sensorIndex]) {
      this.channels[sensorIndex].contractionCount = 0;
      this.channels[sensorIndex].triggerActive = false;
    } else {
      this.channels.forEach((c) => {
        c.contractionCount = 0;
        c.triggerActive = false;
      });
    }
    if (!fromBroadcast) {
      this.postBroadcast({
        kind: 'CMD',
        senderId: this.windowId,
        cmd: 'resetContractions',
        payload: sensorIndex,
      });
    }
    this.scheduleNotify(true);
  }

  private processSample(sensorIndex: number, sampleUv: number, rawAdcVal: number) {
    const ch = this.channels[sensorIndex];
    if (!ch) return;

    let y = sampleUv;
    if (this.config.bandStopFilter) {
      const bank = this.config.bandStopFreqHz === 60 ? this.notch60Coeffs : this.notch50Coeffs;
      for (let k = 0; k < bank.length; k += 1) {
        y = ch.notchStates[k].step(y, bank[k]);
      }
    }

    let rectUv = 0;
    if (this.config.bandPassFilter) {
      y = ch.bpHpStates[0].step(y, this.bpHpCoeffs[0]);
      y = ch.bpHpStates[1].step(y, this.bpHpCoeffs[1]);
      y = ch.bpLpStates[0].step(y, this.bpLpCoeffs[0]);
      y = ch.bpLpStates[1].step(y, this.bpLpCoeffs[1]);
      rectUv = Math.abs(y);
    } else {
      let hp = ch.hp1States[0].step(y, this.hp1Coeffs[0]);
      hp = ch.hp1States[1].step(hp, this.hp1Coeffs[1]);
      rectUv = Math.abs(hp);
    }

    // 3-stage cascaded MovingAverage (MYOblue_GUI.py lines 1225-1229)
    const alpha = this.config.envelopeSmoothingCoefficient;
    ch.ma[0] = (1 - alpha) * rectUv + alpha * ch.ma[0];
    ch.ma[1] = (1 - alpha) * ch.ma[0] + alpha * ch.ma[1];
    ch.ma[2] = (1 - alpha) * ch.ma[1] + alpha * ch.ma[2];
    const envUv = ch.ma[2] * 2;

    // Sliding RMS over RMSinterval * fs samples
    const targetWinLen = Math.max(10, Math.min(4000, Math.round(this.config.rmsIntervalSec * this.config.sampleRateHz)));
    if (ch.rmsWindowSamples.length !== targetWinLen) {
      ch.rmsWindowSamples = new Array<number>(targetWinLen).fill(0);
      ch.rmsWindowIdx = 0;
      ch.rmsWindowCount = 0;
      ch.rmsSqSum = 0;
    }
    const oldVal = ch.rmsWindowSamples[ch.rmsWindowIdx];
    const sqNew = envUv * envUv;
    ch.rmsWindowSamples[ch.rmsWindowIdx] = sqNew;
    ch.rmsSqSum = Math.max(0, ch.rmsSqSum - oldVal + sqNew);
    ch.rmsWindowIdx = (ch.rmsWindowIdx + 1) % targetWinLen;
    if (ch.rmsWindowCount < targetWinLen) ch.rmsWindowCount += 1;
    const rmsUv = Math.sqrt(ch.rmsSqSum / Math.max(1, ch.rmsWindowCount));

    // Contraction hysteresis counter (MYOblue_GUI.py lines 809-814)
    const trig = this.config.triggerValuesUv[sensorIndex] ?? 100;
    if (!ch.triggerActive && rmsUv >= trig) {
      ch.triggerActive = true;
      ch.contractionCount += 1;
    } else if (ch.triggerActive && rmsUv < trig) {
      ch.triggerActive = false;
    }

    appendRingU16(ch.rawAdcRing, ch.ringLen, rawAdcVal);
    appendRingFloat(ch.signalRing, ch.ringLen, y);
    appendRingFloat(ch.rectRing, ch.ringLen, rectUv);
    appendRingFloat(ch.envelopeRing, ch.ringLen, envUv);
    appendRingFloat(ch.rmsRing, ch.ringLen, rmsUv);
    if (ch.ringLen < DISPLAY_RING_CAP) ch.ringLen += 1;
    ch.totalSamples += 1;
  }

  /**
   * Ingests either a full 119-sample ELEMYO 246-byte burst packet
   * or a scalar 2-channel EMG telemetry packet (from BLE UART / JSON / HTTP).
   */
  ingestPacket(packet: LiveHardwarePacket): { ch1Mv: number; ch2Mv: number; batteryPct?: number } {
    if (packet.type !== 'myoblue_emg') return { ch1Mv: 0, ch2Mv: 0 };
    this.isLocalHardwareMaster = true;
    this.remoteSnapshot = null;

    if (Array.isArray(packet.myoblueSamplesUv) && packet.myoblueSamplesUv.length > 0) {
      const idx = Math.max(0, Math.min(MYOBLUE_MAX_SENSORS - 1, packet.myoblueSensorIndex ?? 0));
      const ch = this.channels[idx];
      if (typeof packet.myoblueBatteryV === 'number') {
        ch.batteryV = packet.myoblueBatteryV;
        ch.batteryPct = packet.batteryPct ?? myoblueBatteryVoltsToPct(packet.myoblueBatteryV);
      }
      if (typeof packet.myoblueMsgNum === 'number') {
        if (ch.lastMsgNum > 0 && packet.myoblueMsgNum - ch.lastMsgNum > 1) {
          ch.packetLossCount += packet.myoblueMsgNum - ch.lastMsgNum - 1;
        }
        ch.lastMsgNum = packet.myoblueMsgNum;
      }

      const rawArr = packet.myoblueRawAdc;
      for (let i = 0; i < packet.myoblueSamplesUv.length; i += 1) {
        const uv = packet.myoblueSamplesUv[i];
        const rawAdc =
          rawArr && rawArr[i] !== undefined
            ? rawArr[i]
            : Math.max(0, Math.min(16383, Math.round(uv / MYOBLUE_UV_PER_LSB + MYOBLUE_ADC_MIDPOINT)));
        this.processSample(idx, uv, rawAdc);
      }

      // FFT update on selected channel
      if (idx === this.config.selectedFftSensor && ch.ringLen >= 64) {
        const fft = computeFft512(ch.signalRing, ch.ringLen);
        for (let k = 0; k < fft.length; k += 1) {
          ch.fftSmoothed[k] = 0.5 * ch.fftSmoothed[k] + 0.5 * fft[k];
        }
      }

      if (this.recording && idx === 0) {
        const step = Math.max(1, Math.floor(packet.myoblueSamplesUv.length / 20));
        const tBase = (Date.now() - this.recordStartMs) / 1000;
        for (let s = 0; s < packet.myoblueSamplesUv.length; s += step) {
          const rawAdcRow = this.channels.map((c) =>
            c.ringLen > 0 ? c.rawAdcRing[c.ringLen - 1] : MYOBLUE_ADC_MIDPOINT
          );
          const filtRow = this.channels.map((c) =>
            c.ringLen > 0 ? Math.round(c.signalRing[c.ringLen - 1]) : 0
          );
          this.recordedRows.push({
            tSec: Number((tBase + s / this.config.sampleRateHz).toFixed(3)),
            rawAdc: rawAdcRow,
            filteredUv: filtRow,
          });
        }
      }

      this.activeModeLabel = `Live 1000 Hz (${packet.source === 'web_serial' ? 'USB Приёмник' : packet.source})`;
    } else {
      // Scalar packet (mV -> uV for CH1 & CH2)
      const uv1 = Number(packet.emgCh1Mv ?? 0) * 1000;
      const uv2 = Number(packet.emgCh2Mv ?? 0) * 1000;
      // Feed 16 subsamples per incoming packet at ~50Hz so envelope/RMS/filters stay responsive
      const sub = 16;
      for (let s = 0; s < sub; s += 1) {
        const raw1 = Math.max(0, Math.min(16383, Math.round(uv1 / MYOBLUE_UV_PER_LSB + MYOBLUE_ADC_MIDPOINT)));
        const raw2 = Math.max(0, Math.min(16383, Math.round(uv2 / MYOBLUE_UV_PER_LSB + MYOBLUE_ADC_MIDPOINT)));
        this.processSample(0, uv1, raw1);
        this.processSample(1, uv2, raw2);
      }
      if (this.channels[0].ringLen >= 64) {
        const targetCh = this.channels[this.config.selectedFftSensor] || this.channels[0];
        const fft = computeFft512(targetCh.signalRing, targetCh.ringLen);
        for (let k = 0; k < fft.length; k += 1) {
          targetCh.fftSmoothed[k] = 0.5 * targetCh.fftSmoothed[k] + 0.5 * fft[k];
        }
      }
      if (this.recording) {
        this.recordedRows.push({
          tSec: Number(((Date.now() - this.recordStartMs) / 1000).toFixed(3)),
          rawAdc: this.channels.map((c) => (c.ringLen > 0 ? c.rawAdcRing[c.ringLen - 1] : MYOBLUE_ADC_MIDPOINT)),
          filteredUv: this.channels.map((c) => (c.ringLen > 0 ? Math.round(c.signalRing[c.ringLen - 1]) : 0)),
        });
      }
      this.activeModeLabel = `Live (${packet.source === 'web_serial' ? 'USB Serial' : 'BLE'})`;
    }

    this.scheduleNotify(false);

    const ch1 = this.channels[0];
    const ch2 = this.channels[1];
    const ch1Uv =
      ch1.ringLen > 0
        ? this.config.rms
          ? ch1.rmsRing[ch1.ringLen - 1]
          : this.config.envelope
          ? ch1.envelopeRing[ch1.ringLen - 1]
          : Math.abs(ch1.signalRing[ch1.ringLen - 1])
        : 0;
    const ch2Uv =
      ch2.ringLen > 0
        ? this.config.rms
          ? ch2.rmsRing[ch2.ringLen - 1]
          : this.config.envelope
          ? ch2.envelopeRing[ch2.ringLen - 1]
          : Math.abs(ch2.signalRing[ch2.ringLen - 1])
        : 0;

    return {
      ch1Mv: Number((ch1Uv / 1000).toFixed(3)),
      ch2Mv: Number((ch2Uv / 1000).toFixed(3)),
      batteryPct: ch1.batteryPct || packet.batteryPct,
    };
  }

  startRecording(fromBroadcast = false) {
    if (!fromBroadcast && this.remoteConnected && !this.isLocalHardwareMaster) {
      this.postBroadcast({ kind: 'CMD', senderId: this.windowId, cmd: 'startRecording' });
      return;
    }
    this.isLocalHardwareMaster = true;
    this.recordedRows = [];
    this.recordStartMs = Date.now();
    this.recording = true;
    this.addLog('Запись ЭМГ начата (.txt / .bin)');
    this.scheduleNotify(true);
  }

  stopRecording(fromBroadcast = false) {
    if (!fromBroadcast && this.remoteConnected && !this.isLocalHardwareMaster) {
      this.postBroadcast({ kind: 'CMD', senderId: this.windowId, cmd: 'stopRecording' });
      return;
    }
    this.recording = false;
    this.addLog(`Запись остановлена (${this.recordedRows.length} отсчётов)`);
    this.scheduleNotify(true);
  }

  requestDownloadRecorded(format: 'txt' | 'bin') {
    if (this.recordedRows.length > 0) {
      const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      if (format === 'txt') {
        this.triggerBlobDownload(
          new Blob([this.buildRecordedTxt()], { type: 'text/plain;charset=utf-8' }),
          `myoblue_${stamp}.txt`
        );
      } else {
        const bytes = this.buildRecordedBin();
        const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
        this.triggerBlobDownload(
          new Blob([buffer], { type: 'application/octet-stream' }),
          `myoblue_${stamp}.bin`
        );
      }
      return;
    }
    if (this.remoteConnected) {
      this.postBroadcast({
        kind: 'CMD',
        senderId: this.windowId,
        cmd: 'requestExport',
        payload: format,
      });
    }
  }

  buildRecordedTxt(): string {
    const header = [
      `Date: ${new Date().toISOString().slice(0, 10).replace(/-/g, '.')}`,
      `Time: ${new Date().toTimeString().slice(0, 8)}`,
      'File format:',
      '8 sensors data in uV and timestamp (ELEMYO MYOblue-GUI compatible)',
    ];
    const lines = this.recordedRows.map(
      (r) => `${r.filteredUv.join(' ')} ${r.tSec.toFixed(3)}`
    );
    return [...header, ...lines].join('\n');
  }

  buildRecordedBin(): Uint8Array {
    // 8 * uint16 LE = 16 bytes per row (exact MYOblue_GUI.py struct.pack("H H H H H H H H", ...) format)
    const buf = new ArrayBuffer(this.recordedRows.length * 16);
    const dv = new DataView(buf);
    this.recordedRows.forEach((row, idx) => {
      const base = idx * 16;
      for (let s = 0; s < 8; s += 1) {
        dv.setUint16(base + s * 2, row.rawAdc[s] ?? MYOBLUE_ADC_MIDPOINT, true);
      }
    });
    return new Uint8Array(buf);
  }

  loadBinPlayback(fileName: string, bytes: Uint8Array) {
    this.stopPlayback(true);
    this.isLocalHardwareMaster = true;
    this.remoteSnapshot = null;
    const totalSamples = Math.floor(bytes.byteLength / 16);
    if (totalSamples <= 0) {
      this.addLog(`Файл ${fileName} не содержит 16-байтовых записей MYOblue .bin`);
      return;
    }
    const u16 = new Uint16Array(totalSamples * 8);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < totalSamples * 8; i += 1) {
      u16[i] = dv.getUint16(i * 2, true);
    }
    this.playbackData = u16;
    this.playbackFileName = fileName;
    this.playbackCursor = 0;
    this.refresh(true);
    this.addLog(`Загружен файл воспроизведения: ${fileName} (${totalSamples} отсч.)`);
    this.startPlayback();
  }

  startPlayback() {
    if (!this.playbackData) return;
    if (this.playbackTimer) clearInterval(this.playbackTimer);
    this.isLocalHardwareMaster = true;
    this.playbackPlaying = true;
    this.activeModeLabel = `Воспроизведение: ${this.playbackFileName}`;
    const totalRows = Math.floor(this.playbackData.length / 8);
    this.playbackTimer = setInterval(() => {
      if (!this.playbackData || this.paused) return;
      const chunkRows = 40; // 40ms @ 1000Hz per 40ms tick
      for (let r = 0; r < chunkRows; r += 1) {
        if (this.playbackCursor >= totalRows) {
          this.playbackCursor = 0;
        }
        const base = this.playbackCursor * 8;
        for (let s = 0; s < this.config.sensorsNumber; s += 1) {
          const raw = this.playbackData[base + s];
          const uv = (raw - MYOBLUE_ADC_MIDPOINT) * MYOBLUE_UV_PER_LSB;
          this.processSample(s, uv, raw);
        }
        this.playbackCursor += 1;
      }
      const fftCh = this.channels[this.config.selectedFftSensor] || this.channels[0];
      if (fftCh.ringLen >= 64) {
        const fft = computeFft512(fftCh.signalRing, fftCh.ringLen);
        for (let k = 0; k < fft.length; k += 1) {
          fftCh.fftSmoothed[k] = 0.5 * fftCh.fftSmoothed[k] + 0.5 * fft[k];
        }
      }
      this.scheduleNotify(false);
    }, 40);
    this.scheduleNotify(true);
  }

  seekPlaybackPct(pct: number, fromBroadcast = false) {
    if (!fromBroadcast && this.remoteConnected && !this.isLocalHardwareMaster) {
      this.postBroadcast({ kind: 'CMD', senderId: this.windowId, cmd: 'seekPlaybackPct', payload: pct });
      return;
    }
    if (!this.playbackData) return;
    const totalRows = Math.floor(this.playbackData.length / 8);
    this.playbackCursor = Math.max(0, Math.min(totalRows - 1, Math.round((pct / 100) * totalRows)));
    this.scheduleNotify(true);
  }

  stopPlayback(fromBroadcast = false) {
    if (!fromBroadcast && this.remoteConnected && !this.isLocalHardwareMaster) {
      this.postBroadcast({ kind: 'CMD', senderId: this.windowId, cmd: 'stopPlayback' });
      return;
    }
    if (this.playbackTimer) {
      clearInterval(this.playbackTimer);
      this.playbackTimer = null;
    }
    this.playbackPlaying = false;
    this.activeModeLabel = 'Ожидание сигнала';
    this.scheduleNotify(true);
  }

  private scheduleNotify(immediate: boolean) {
    if (immediate) {
      if (this.notifyTimer) {
        clearTimeout(this.notifyTimer);
        this.notifyTimer = null;
      }
      this.emit();
      return;
    }
    if (this.notifyTimer || this.paused) return;
    this.notifyTimer = setTimeout(() => {
      this.notifyTimer = null;
      this.emit();
    }, 55); // ~18 fps smooth UI updates
  }

  private emit() {
    const snap =
      !this.isLocalHardwareMaster && this.remoteSnapshot
        ? this.remoteSnapshot
        : this.buildLocalSnapshot();
    this.listeners.forEach((fn) => fn(snap));
    if (this.isLocalHardwareMaster || !this.remoteConnected) {
      this.postBroadcast({
        kind: 'SNAPSHOT',
        senderId: this.windowId,
        snapshot: snap,
      });
    }
  }

  getSnapshot(): MyoBlueRuntimeSnapshot {
    if (!this.isLocalHardwareMaster && this.remoteSnapshot) {
      return this.remoteSnapshot;
    }
    return this.buildLocalSnapshot();
  }

  private buildLocalSnapshot(): MyoBlueRuntimeSnapshot {
    const visibleCount = this.config.sensorsNumber;
    const channels: MyoBlueChannelSnapshot[] = Array.from({ length: visibleCount }, (_, i) => {
      const ch = this.channels[i];
      const len = ch.ringLen;
      let peakUv = 0;
      for (let j = 0; j < len; j += 1) {
        const a = Math.abs(ch.signalRing[j]);
        if (a > peakUv) peakUv = a;
      }
      return {
        sensorIndex: i,
        color: MYOBLUE_SENSOR_COLORS[i],
        batteryV: ch.batteryV,
        batteryPct: ch.batteryPct,
        msgNum: ch.lastMsgNum,
        packetLossCount: ch.packetLossCount,
        triggerValueUv: this.config.triggerValuesUv[i] ?? 100,
        triggerActive: ch.triggerActive,
        contractionCount: ch.contractionCount,
        currentSignalUv: len > 0 ? Number(ch.signalRing[len - 1].toFixed(1)) : 0,
        currentEnvelopeUv: len > 0 ? Number(ch.envelopeRing[len - 1].toFixed(1)) : 0,
        currentRmsUv: len > 0 ? Number(ch.rmsRing[len - 1].toFixed(1)) : 0,
        peakUv: Number(peakUv.toFixed(1)),
        totalSamples: ch.totalSamples,
        signalSeriesUv: this.config.rawEmg ? downsampleSeries(ch.signalRing, len) : [],
        rectSeriesUv: !this.config.rawEmg && this.config.rectification ? downsampleSeries(ch.rectRing, len) : [],
        envelopeSeriesUv: this.config.envelope ? downsampleSeries(ch.envelopeRing, len) : [],
        rmsSeriesUv: this.config.rms ? downsampleSeries(ch.rmsRing, len) : [],
      };
    });

    const fftCh = this.channels[this.config.selectedFftSensor] || this.channels[0];
    const binsCount = 128; // 0..500 Hz in ~3.9 Hz steps
    const fftBinsHz = new Array<number>(binsCount);
    const fftMagnitudes = new Array<number>(binsCount);
    let maxMag = 0;
    let domHz = 0;
    for (let i = 0; i < binsCount; i += 1) {
      const srcIdx = Math.min(255, i * 2 + 1);
      const hz = Math.round((srcIdx * this.config.sampleRateHz) / 512);
      const mag = Number(fftCh.fftSmoothed[srcIdx].toFixed(2));
      fftBinsHz[i] = hz;
      fftMagnitudes[i] = mag;
      if (mag > maxMag && hz >= 5) {
        maxMag = mag;
        domHz = hz;
      }
    }

    const totalPlaybackRows = this.playbackData ? Math.floor(this.playbackData.length / 8) : 0;
    const playbackProgressPct =
      totalPlaybackRows > 0 ? Math.round((this.playbackCursor / totalPlaybackRows) * 100) : 0;

    return {
      config: this.config,
      paused: this.paused,
      recording: this.recording,
      recordedRowsCount: this.recordedRows.length,
      playbackMode: this.playbackPlaying,
      playbackFileName: this.playbackFileName,
      playbackProgressPct,
      activeModeLabel: this.activeModeLabel,
      channels,
      fftBinsHz,
      fftMagnitudes,
      fftDominantHz: domHz,
      logs: this.logs,
    };
  }

  subscribe(fn: (snap: MyoBlueRuntimeSnapshot) => void): () => void {
    this.listeners.add(fn);
    fn(this.getSnapshot());
    return () => {
      this.listeners.delete(fn);
    };
  }
}

export const myoBlueRuntime = new MyoBlueRuntimeManager();

export function useMyoBlueRuntime(): MyoBlueRuntimeSnapshot {
  const [state, setState] = useState<MyoBlueRuntimeSnapshot>(() => myoBlueRuntime.getSnapshot());
  useEffect(() => {
    return myoBlueRuntime.subscribe(setState);
  }, []);
  return state;
}
