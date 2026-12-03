import { useEffect, useState } from 'react';
import type {
  EquipmentDevice,
  EquipmentType,
  HardwareTransportMode,
  LiveHardwarePacket,
  NativeBluetoothProtocol,
  WinchDriveState,
} from '../types';
import { apiRequest } from './api';
import {
  clearAllBleDeviceCaches,
  getAllBleDeviceCaches,
  getBleDeviceCache,
  removeBleDeviceCache,
  saveBleDeviceCache,
  updateBleDeviceCacheMetadata,
  type CachedBleDeviceState,
} from './bleDeviceCache';
import {
  connectEsp32WebSerial,
  connectHardwareWebSocketBridge,
  connectNativeBluetoothStream,
  connectRealBleDeviceStream,
  nativeMyoDecoder,
  type ActiveHardwareHandle,
  type BleBpMeasurementResult,
  type BlePairResult,
} from './bluetooth';
import { myoBlueRuntime } from './myoblueEngine';

export type HardwareConnectionState =
  | 'connected'
  | 'connecting'
  | 'reconnecting'
  | 'standby'
  | 'ready'
  | 'error'
  | 'disconnected';

export interface CachedChannelMetadata {
  ready?: boolean;
  connectionState?: HardwareConnectionState;
  connectionError?: string;
  reconnectAttempt?: number;
  lastStatus?: string;
  cachedDeviceName?: string;
  cachedTransport?: Exclude<HardwareTransportMode, 'disconnected'>;
  cachedAddress?: string;
  cachedAddressType?: 'public' | 'random' | 'unspecified';
  cachedNativeDeviceId?: string;
  cachedProtocol?: NativeBluetoothProtocol;
  cachedWebBleDeviceId?: string;
  cachedReadingText?: string;
  lastConnectedAt?: string;
}

export interface WinchCommandLogEntry {
  id: string;
  ts: string;
  dir: 'TX' | 'RX' | 'SIM';
  payload: string;
  transport: string;
}

export interface LiveSensorsSnapshot {
  esp32: CachedChannelMetadata & {
    streaming: boolean;
    rawLh: number;
    rawRh: number;
    rawLf: number;
    rawRf: number;
    lh: number;
    rh: number;
    lf: number;
    rf: number;
    totalKg: number;
    lastPacketAt?: string;
    source?: string;
  };
  myoblue: CachedChannelMetadata & {
    streaming: boolean;
    rawCh1Mv: number;
    rawCh2Mv: number;
    ch1Mv: number;
    ch2Mv: number;
    batteryV?: number;
    batteryPct?: number;
    contractionsCh1?: number;
    contractionsCh2?: number;
    lastPacketAt?: string;
    source?: string;
  };
  wahoo: CachedChannelMetadata & {
    streaming: boolean;
    heartRateBpm: number;
    sensorContact?: boolean;
    lastPacketAt?: string;
    source?: string;
  };
  scale: CachedChannelMetadata & {
    streaming: boolean;
    standby?: boolean;
    rawWeightKg: number | null;
    rawImpedanceOhm: number | null;
    stabilized: boolean;
    lastPacketAt?: string;
    source?: string;
  };
  bp: CachedChannelMetadata & {
    streaming: boolean;
    standby?: boolean;
    sys: number | null;
    dia: number | null;
    map: number | null;
    pulse: number | null;
    lastPacketAt?: string;
    source?: string;
  };
  winch: CachedChannelMetadata & {
    streaming: boolean;
    virtualMode: boolean;
    feedSessionTelemetry: boolean;
    driveState: WinchDriveState;
    tensionKg: number;
    targetKg: number;
    maxKg: number;
    speedPct: number;
    motorHz: number;
    voltageV: 220;
    autoLock: boolean;
    autoHold: boolean;
    ropeTravelCm: number;
    hardwareCutoutKg: number;
    lastCommand?: string;
    commandLog: WinchCommandLogEntry[];
    lastPacketAt?: string;
    source?: string;
  };
}

const initialSnapshot = (): LiveSensorsSnapshot => ({
  esp32: { streaming: false, ready: false, connectionState: 'disconnected', rawLh: 0, rawRh: 0, rawLf: 0, rawRf: 0, lh: 0, rh: 0, lf: 0, rf: 0, totalKg: 0 },
  myoblue: { streaming: false, ready: false, connectionState: 'disconnected', rawCh1Mv: 0, rawCh2Mv: 0, ch1Mv: 0, ch2Mv: 0 },
  wahoo: { streaming: false, ready: false, connectionState: 'disconnected', heartRateBpm: 0 },
  scale: { streaming: false, standby: false, ready: false, connectionState: 'disconnected', rawWeightKg: null, rawImpedanceOhm: null, stabilized: false },
  bp: { streaming: false, standby: false, ready: false, connectionState: 'disconnected', sys: null, dia: null, map: null, pulse: null },
  winch: {
    streaming: false,
    ready: false,
    connectionState: 'disconnected',
    virtualMode: true,
    feedSessionTelemetry: true,
    driveState: 'IDLE',
    tensionKg: 0,
    targetKg: 80,
    maxKg: 140,
    speedPct: 35,
    motorHz: 0,
    voltageV: 220,
    autoLock: true,
    autoHold: false,
    ropeTravelCm: 0,
    hardwareCutoutKg: 260,
    commandLog: [],
  },
});

let snapshot: LiveSensorsSnapshot = initialSnapshot();
const handles = new Map<EquipmentType, ActiveHardwareHandle>();
const deviceRegistry = new Map<EquipmentType, EquipmentDevice>();
const listeners = new Set<(s: LiveSensorsSnapshot) => void>();
const bpWaiters = new Set<(pkt: LiveHardwarePacket) => void>();
let lastServerSyncAt: Record<string, number> = {};

function appendWinchLog(dir: WinchCommandLogEntry['dir'], payload: string, transport: string) {
  const entry: WinchCommandLogEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    ts: new Date().toTimeString().slice(0, 8),
    dir,
    payload,
    transport,
  };
  snapshot.winch = {
    ...snapshot.winch,
    commandLog: [entry, ...snapshot.winch.commandLog].slice(0, 40),
  };
}

function notifyListeners() {
  const copy: LiveSensorsSnapshot = {
    esp32: { ...snapshot.esp32 },
    myoblue: { ...snapshot.myoblue },
    wahoo: { ...snapshot.wahoo },
    scale: { ...snapshot.scale },
    bp: { ...snapshot.bp },
    winch: { ...snapshot.winch, commandLog: [...snapshot.winch.commandLog] },
  };
  listeners.forEach((fn) => fn(copy));
}

let lastSyncedMyoConfigJson = '';

export function syncHardwareDeviceRegistry(equipment: EquipmentDevice[]) {
  equipment.forEach((dev) => {
    deviceRegistry.set(dev.type, dev);
    if (dev.type === 'myoblue_emg' && dev.hardwareConfig?.myoblueConfig) {
      const json = JSON.stringify(dev.hardwareConfig.myoblueConfig);
      if (json !== lastSyncedMyoConfigJson) {
        lastSyncedMyoConfigJson = json;
        myoBlueRuntime.updateConfig(dev.hardwareConfig.myoblueConfig, false);
      }
    }
    if (dev.type === 'winch_controller' && dev.hardwareConfig?.winchConfig && !snapshot.winch.streaming) {
      const wc = dev.hardwareConfig.winchConfig;
      snapshot.winch = {
        ...snapshot.winch,
        maxKg: wc.defaultMaxKg ?? snapshot.winch.maxKg,
        speedPct: wc.defaultSpeedPct ?? snapshot.winch.speedPct,
        autoLock: wc.autoLock ?? snapshot.winch.autoLock,
        autoHold: wc.autoHold ?? snapshot.winch.autoHold,
        hardwareCutoutKg: wc.hardwareSafetyCutoutKg ?? snapshot.winch.hardwareCutoutKg,
      };
    }
  });
}

function getSnapshotChannel(type: EquipmentType): CachedChannelMetadata & { streaming: boolean } {
  if (type === 'esp32_limbs') return snapshot.esp32;
  if (type === 'myoblue_emg') return snapshot.myoblue;
  if (type === 'wahoo_tickr') return snapshot.wahoo;
  if (type === 'xiaomi_scale') return snapshot.scale;
  if (type === 'winch_controller') return snapshot.winch;
  return snapshot.bp;
}

function setChannelCacheMetadata(type: EquipmentType, patch: CachedChannelMetadata) {
  if (type === 'esp32_limbs') {
    snapshot.esp32 = { ...snapshot.esp32, ...patch };
  } else if (type === 'myoblue_emg') {
    snapshot.myoblue = { ...snapshot.myoblue, ...patch };
  } else if (type === 'wahoo_tickr') {
    snapshot.wahoo = { ...snapshot.wahoo, ...patch };
  } else if (type === 'xiaomi_scale') {
    snapshot.scale = {
      ...snapshot.scale,
      ...patch,
      ...(patch.ready && !snapshot.scale.lastStatus && patch.cachedDeviceName
        ? { lastStatus: `Готов к работе (${patch.cachedDeviceName})` }
        : {}),
    };
  } else if (type === 'bp_b05') {
    snapshot.bp = {
      ...snapshot.bp,
      ...patch,
      ...(patch.ready && !snapshot.bp.lastStatus && patch.cachedDeviceName
        ? { lastStatus: `Готов к работе (${patch.cachedDeviceName})` }
        : {}),
    };
  } else if (type === 'winch_controller') {
    snapshot.winch = { ...snapshot.winch, ...patch };
  }
}

export function setHardwareConnectionStatus(
  type: EquipmentType,
  patch: {
    connectionState: HardwareConnectionState;
    connectionError?: string;
    reconnectAttempt?: number;
    lastStatus?: string;
    source?: string;
    streaming?: boolean;
    standby?: boolean;
  }
) {
  if (type === 'esp32_limbs') {
    snapshot.esp32 = { ...snapshot.esp32, ...patch };
  } else if (type === 'myoblue_emg') {
    snapshot.myoblue = { ...snapshot.myoblue, ...patch };
  } else if (type === 'wahoo_tickr') {
    snapshot.wahoo = { ...snapshot.wahoo, ...patch };
  } else if (type === 'xiaomi_scale') {
    snapshot.scale = { ...snapshot.scale, ...patch };
  } else if (type === 'bp_b05') {
    snapshot.bp = { ...snapshot.bp, ...patch };
  } else if (type === 'winch_controller') {
    snapshot.winch = { ...snapshot.winch, ...patch };
  }
  notifyListeners();
}

function applyCacheEntryToSnapshot(entry: CachedBleDeviceState) {
  const ch = getSnapshotChannel(entry.type);
  const keepState =
    ch.connectionState &&
    ch.connectionState !== 'disconnected' &&
    ch.connectionState !== 'ready';
  setChannelCacheMetadata(entry.type, {
    ready: entry.readyOnStartup,
    ...(!keepState ? { connectionState: entry.readyOnStartup ? 'ready' : 'disconnected' } : {}),
    cachedDeviceName: entry.deviceName,
    cachedTransport: entry.transport,
    cachedAddress: entry.nativeAddress,
    cachedAddressType: entry.nativeAddressType,
    cachedNativeDeviceId: entry.nativeDeviceId,
    cachedProtocol: entry.nativeProtocol,
    cachedWebBleDeviceId: entry.webBleDeviceId,
    cachedReadingText: entry.lastReadingText,
    lastConnectedAt: entry.lastConnectedAt,
  });
}

export async function cacheSuccessfulBleConnection(params: {
  device: EquipmentDevice;
  transport: Exclude<HardwareTransportMode, 'disconnected'>;
  deviceName: string;
  webBleDeviceId?: string;
  nativeDeviceId?: string;
  nativeAddress?: string;
  nativeAddressType?: 'public' | 'random' | 'unspecified';
  nativePort?: string;
  nativeProtocol?: NativeBluetoothProtocol;
  batteryPct?: number;
  discoveredServices?: string[];
  lastReadingText?: string;
}): Promise<void> {
  const { device } = params;
  if (params.transport === 'virtual_test') {
    return;
  }
  const entry: CachedBleDeviceState = {
    type: device.type,
    equipmentId: device.id,
    deviceName: params.deviceName || device.hardwareConfig?.lastDeviceName || device.name,
    transport: params.transport,
    webBleDeviceId: params.webBleDeviceId,
    nativeDeviceId: params.nativeDeviceId,
    nativeAddress:
      params.nativePort ||
      params.nativeAddress ||
      params.nativeDeviceId ||
      device.hardwareConfig?.nativeAddress,
    nativeAddressType: params.nativeAddressType,
    nativePort: params.nativePort,
    nativeProtocol: params.nativeProtocol || device.hardwareConfig?.nativeProtocol,
    deviceNameFilter: device.hardwareConfig?.deviceNameFilter,
    bridgeUrl: device.hardwareConfig?.bridgeUrl,
    serialBaudRate: device.hardwareConfig?.serialBaudRate,
    batteryPct: params.batteryPct ?? device.batteryPct,
    discoveredServices: params.discoveredServices,
    lastReadingText: params.lastReadingText,
    lastConnectedAt: new Date().toISOString(),
    readyOnStartup: true,
    calibration: device.calibration,
  };
  await saveBleDeviceCache(entry);
  setChannelCacheMetadata(device.type, {
    ready: handles.has(device.type) ? false : true,
    cachedDeviceName: entry.deviceName,
    cachedTransport: entry.transport,
    cachedAddress: entry.nativeAddress,
    cachedAddressType: entry.nativeAddressType,
    cachedNativeDeviceId: entry.nativeDeviceId,
    cachedProtocol: entry.nativeProtocol,
    cachedWebBleDeviceId: entry.webBleDeviceId,
    cachedReadingText: entry.lastReadingText,
    lastConnectedAt: entry.lastConnectedAt,
  });
  notifyListeners();
}

function applyCalibratedEsp32(
  raw: { lh: number; rh: number; lf: number; rf: number },
  dev?: EquipmentDevice
) {
  const z = dev?.hardwareConfig?.esp32ZeroOffsets || { lh: 0, rh: 0, lf: 0, rf: 0 };
  const f = dev?.hardwareConfig?.esp32ScaleFactors || { lh: 1, rh: 1, lf: 1, rf: 1 };
  const lh = Number(Math.max(0, (raw.lh - (z.lh || 0)) * (f.lh || 1)).toFixed(1));
  const rh = Number(Math.max(0, (raw.rh - (z.rh || 0)) * (f.rh || 1)).toFixed(1));
  const lf = Number(Math.max(0, (raw.lf - (z.lf || 0)) * (f.lf || 1)).toFixed(1));
  const rf = Number(Math.max(0, (raw.rf - (z.rf || 0)) * (f.rf || 1)).toFixed(1));
  return { lh, rh, lf, rf, totalKg: Number((lh + rh + lf + rf).toFixed(1)) };
}

function applyCalibratedMyo(rawCh1: number, rawCh2: number, dev?: EquipmentDevice) {
  const gain = dev?.hardwareConfig?.emgGain ?? 1.0;
  const base = dev?.hardwareConfig?.emgBaselineMv ?? 0;
  return {
    ch1Mv: Number(Math.max(0, (rawCh1 - base) * gain).toFixed(2)),
    ch2Mv: Number(Math.max(0, (rawCh2 - base) * gain).toFixed(2)),
  };
}

export function ingestHardwarePacket(
  packet: LiveHardwarePacket,
  onDeviceUpdated?: (dev: EquipmentDevice) => void
) {
  const dev = deviceRegistry.get(packet.type);
  const nowStr = new Date().toISOString();
  let readingText = '';

  if (packet.type === 'esp32_limbs') {
    const raw = {
      lh: Number(packet.lh ?? 0),
      rh: Number(packet.rh ?? 0),
      lf: Number(packet.lf ?? 0),
      rf: Number(packet.rf ?? 0),
    };
    const cal = applyCalibratedEsp32(raw, dev);
    snapshot.esp32 = {
      ...snapshot.esp32,
      streaming: true,
      ready: false,
      connectionState: 'connected',
      connectionError: undefined,
      reconnectAttempt: 0,
      rawLh: raw.lh,
      rawRh: raw.rh,
      rawLf: raw.lf,
      rawRf: raw.rf,
      ...cal,
      lastPacketAt: nowStr,
      source: packet.source,
    };
    readingText = `ЛР ${cal.lh} · ПР ${cal.rh} · ЛН ${cal.lf} · ПН ${cal.rf} кг`;
  } else if (packet.type === 'myoblue_emg') {
    const processed = myoBlueRuntime.ingestPacket(packet);
    const r1 = packet.emgCh1Mv !== undefined ? Number(packet.emgCh1Mv) : processed.ch1Mv;
    const r2 = packet.emgCh2Mv !== undefined ? Number(packet.emgCh2Mv) : processed.ch2Mv;
    const cal = applyCalibratedMyo(processed.ch1Mv, processed.ch2Mv, dev);
    const rtSnap = myoBlueRuntime.getSnapshot();
    const battV = rtSnap.channels[0]?.batteryV || packet.myoblueBatteryV;
    const battPct = processed.batteryPct ?? packet.batteryPct;
    const c1 = rtSnap.channels[0]?.contractionCount ?? 0;
    const c2 = rtSnap.channels[1]?.contractionCount ?? 0;
    snapshot.myoblue = {
      ...snapshot.myoblue,
      streaming: true,
      ready: false,
      connectionState: 'connected',
      connectionError: undefined,
      reconnectAttempt: 0,
      rawCh1Mv: r1,
      rawCh2Mv: r2,
      ...cal,
      ...(battV !== undefined ? { batteryV: battV } : {}),
      ...(battPct !== undefined ? { batteryPct: battPct } : {}),
      contractionsCh1: c1,
      contractionsCh2: c2,
      lastPacketAt: nowStr,
      source: packet.source,
    };
    readingText = `CH1: ${cal.ch1Mv.toFixed(2)} мВ · CH2: ${cal.ch2Mv.toFixed(2)} мВ${
      battV ? ` · ${battV.toFixed(2)} В` : ''
    }`;
  } else if (packet.type === 'wahoo_tickr') {
    const hr = Math.round(Number(packet.heartRateBpm ?? 0));
    snapshot.wahoo = {
      ...snapshot.wahoo,
      streaming: true,
      ready: false,
      connectionState: 'connected',
      connectionError: undefined,
      reconnectAttempt: 0,
      heartRateBpm: hr,
      sensorContact: packet.sensorContact,
      lastPacketAt: nowStr,
      source: packet.source,
    };
    readingText =
      hr > 0
        ? `${hr} уд/мин`
        : packet.sensorContact === false
        ? 'Наденьте на предплечье (нет контакта с кожей)'
        : 'Подключён — определение оптического пульса...';
  } else if (packet.type === 'xiaomi_scale') {
    const w = typeof packet.weightKg === 'number' ? packet.weightKg : snapshot.scale.rawWeightKg;
    const imp = typeof packet.impedanceOhm === 'number' ? packet.impedanceOhm : snapshot.scale.rawImpedanceOhm;
    if (w !== null) {
      readingText = `${w.toFixed(1)} кг${imp ? ` · BIA ${imp} Ω` : ''}${packet.stabilized ? ' (стаб.)' : ''}`;
    }
    snapshot.scale = {
      ...snapshot.scale,
      streaming: true,
      standby: false,
      ready: false,
      connectionState: 'connected',
      connectionError: undefined,
      reconnectAttempt: 0,
      rawWeightKg: w,
      rawImpedanceOhm: imp ?? null,
      stabilized: Boolean(packet.stabilized),
      lastStatus: readingText || snapshot.scale.lastStatus,
      cachedReadingText: readingText || snapshot.scale.cachedReadingText,
      lastPacketAt: nowStr,
      source: packet.source,
    };
  } else if (packet.type === 'bp_b05') {
    const sys = typeof packet.sys === 'number' ? packet.sys : null;
    const dia = typeof packet.dia === 'number' ? packet.dia : null;
    const map = typeof packet.map === 'number' ? packet.map : null;
    const pulse = typeof packet.pulse === 'number' ? packet.pulse : null;
    if (sys && dia) {
      readingText = `${sys}/${dia} мм рт. ст.${pulse ? ` · ${pulse} уд/мин` : ''}`;
    }
    snapshot.bp = {
      ...snapshot.bp,
      streaming: true,
      standby: false,
      ready: false,
      connectionState: 'connected',
      connectionError: undefined,
      reconnectAttempt: 0,
      sys: sys ?? snapshot.bp.sys,
      dia: dia ?? snapshot.bp.dia,
      map: map ?? snapshot.bp.map,
      pulse: pulse ?? snapshot.bp.pulse,
      lastStatus: readingText || snapshot.bp.lastStatus,
      cachedReadingText: readingText || snapshot.bp.cachedReadingText,
      lastPacketAt: nowStr,
      source: packet.source,
    };
    if (sys && dia && bpWaiters.size > 0) {
      bpWaiters.forEach((fn) => fn(packet));
    }
  } else if (packet.type === 'winch_controller') {
    const driveState = packet.winchState ?? snapshot.winch.driveState;
    const tensionKg = Number((packet.winchTensionKg ?? snapshot.winch.tensionKg).toFixed(1));
    const speedPct = packet.winchSpeedPct ?? snapshot.winch.speedPct;
    const motorHz = Number((packet.winchMotorHz ?? snapshot.winch.motorHz).toFixed(1));
    const ropeTravelCm = Number((packet.winchRopeTravelCm ?? snapshot.winch.ropeTravelCm).toFixed(1));
    const targetKg = packet.winchTargetKg ?? snapshot.winch.targetKg;
    const maxKg = packet.winchMaxKg ?? snapshot.winch.maxKg;
    const stateRu =
      driveState === 'UP'
        ? 'Набор'
        : driveState === 'DOWN'
        ? 'Спуск'
        : driveState === 'HOLD'
        ? 'Автокорр.'
        : driveState === 'LOCKED_WEIGHT'
        ? 'Автоблок'
        : driveState === 'FAST_DOWN'
        ? 'Быстр.спуск'
        : driveState === 'ESTOP'
        ? 'E-STOP'
        : 'Тормоз';
    readingText = `${packet.source === 'virtual_test' ? 'ТЕСТ ' : ''}220В [${stateRu}] · ${tensionKg.toFixed(1)} кг · ${motorHz.toFixed(1)} Гц`;
    snapshot.winch = {
      ...snapshot.winch,
      streaming: true,
      ready: false,
      connectionState: 'connected',
      connectionError: undefined,
      reconnectAttempt: 0,
      virtualMode: packet.source === 'virtual_test',
      driveState,
      tensionKg,
      speedPct,
      motorHz,
      ropeTravelCm,
      targetKg,
      maxKg,
      lastStatus: readingText,
      lastPacketAt: nowStr,
      source: packet.source,
    };
    if (packet.source !== 'virtual_test') {
      appendWinchLog('RX', readingText, packet.source);
    }
  }

  notifyListeners();

  if (readingText && (packet.type === 'xiaomi_scale' || packet.type === 'bp_b05')) {
    void updateBleDeviceCacheMetadata(packet.type, {
      lastReadingText: readingText,
      ...(packet.batteryPct !== undefined ? { batteryPct: packet.batteryPct } : {}),
    });
  }

  // Throttle DB status updates to max once every 4 seconds per sensor (or immediately for scale/bp)
  if (dev && readingText && onDeviceUpdated && packet.source !== 'http_bridge') {
    const lastTs = lastServerSyncAt[dev.id] || 0;
    const immediate = packet.type === 'xiaomi_scale' || packet.type === 'bp_b05';
    const throttleMs = packet.source === 'virtual_test' ? 6000 : 4000;
    const effectiveBattPct =
      packet.batteryPct ??
      (packet.type === 'myoblue_emg' ? snapshot.myoblue.batteryPct : undefined);
    if (immediate || Date.now() - lastTs > throttleMs) {
      lastServerSyncAt[dev.id] = Date.now();
      apiRequest<EquipmentDevice>(`/api/equipment/${dev.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          connected: true,
          streaming: true,
          lastReadingText: readingText,
          ...(effectiveBattPct !== undefined ? { batteryPct: effectiveBattPct } : {}),
        }),
      })
        .then((updated) => onDeviceUpdated(updated))
        .catch(() => undefined);
    }
  }
}

export async function connectRealHardwareDevice(params: {
  device: EquipmentDevice;
  transportOverride?:
    | 'web_bluetooth'
    | 'native_bluetooth'
    | 'web_serial'
    | 'websocket_bridge'
    | 'virtual_test';
  bridgeUrlOverride?: string;
  acceptAllDevices?: boolean;
  preferredWebBleDeviceId?: string;
  preferredDeviceName?: string;
  silentOnly?: boolean;
  nativeDeviceId?: string;
  nativeDeviceName?: string;
  nativeAddress?: string;
  nativeAddressType?: 'public' | 'random' | 'unspecified';
  nativePort?: string;
  nativeProtocol?: NativeBluetoothProtocol;
  onDeviceUpdated: (dev: EquipmentDevice) => void;
  onDisconnectedNotice?: (reason: string) => void;
}): Promise<BlePairResult> {
  const { device, onDeviceUpdated, onDisconnectedNotice } = params;
  const transport =
    params.transportOverride || device.hardwareConfig?.transport || 'web_bluetooth';

  // Close existing stream for this device type first
  await disconnectRealHardwareDevice({ device, onDeviceUpdated, silent: true });

  let latestProgressText = '';
  let lastProgressSyncAt = 0;
  let enteredStandbyDuringSetup = false;

  if (!params.silentOnly) {
    setHardwareConnectionStatus(device.type, {
      connectionState: 'connecting',
      connectionError: undefined,
      reconnectAttempt: 0,
      lastStatus: 'Установка соединения...',
      source: transport,
    });
  }

  const onProgress = (msg: string) => {
    latestProgressText = msg;
    enteredStandbyDuringSetup = false;
    setHardwareConnectionStatus(device.type, {
      connectionState: 'connected',
      connectionError: undefined,
      reconnectAttempt: 0,
      lastStatus: msg,
      source: transport,
      ...(device.type === 'bp_b05' || device.type === 'xiaomi_scale'
        ? { streaming: true, standby: false }
        : {}),
    });
    const now = Date.now();
    if (now - lastProgressSyncAt > 900) {
      lastProgressSyncAt = now;
      apiRequest<EquipmentDevice>(`/api/equipment/${device.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          connected: true,
          streaming: true,
          lastReadingText: msg,
          lastError: '',
        }),
      })
        .then((updated) => onDeviceUpdated(updated))
        .catch(() => undefined);
    }
  };

  const onStandby = (msg: string) => {
    enteredStandbyDuringSetup = true;
    let readingLabel = msg;
    if (device.type === 'bp_b05') {
      snapshot.bp = {
        ...snapshot.bp,
        streaming: false,
        standby: true,
        connectionState: 'standby',
        connectionError: undefined,
        lastStatus: msg,
      };
      if (snapshot.bp.sys && snapshot.bp.dia) {
        readingLabel = `${snapshot.bp.sys}/${snapshot.bp.dia} мм рт. ст. · ожидание нового замера`;
      }
    } else if (device.type === 'xiaomi_scale') {
      snapshot.scale = {
        ...snapshot.scale,
        streaming: false,
        standby: true,
        connectionState: 'standby',
        connectionError: undefined,
        lastStatus: msg,
      };
      if (snapshot.scale.rawWeightKg !== null) {
        readingLabel = `${snapshot.scale.rawWeightKg.toFixed(1)} кг · готов к взвешиванию`;
      }
    }
    notifyListeners();
    apiRequest<EquipmentDevice>(`/api/equipment/${device.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        connected: true,
        streaming: false,
        lastError: '',
        lastReadingText: readingLabel,
      }),
    })
      .then((updated) => onDeviceUpdated(updated))
      .catch(() => undefined);
  };

  const onReconnecting = (attempt: number, msg: string) => {
    if (
      device.type === 'xiaomi_scale' &&
      snapshot.scale.rawWeightKg !== null &&
      snapshot.scale.lastPacketAt &&
      Date.now() - Date.parse(snapshot.scale.lastPacketAt) < 10000
    ) {
      return;
    }
    setHardwareConnectionStatus(device.type, {
      connectionState: 'reconnecting',
      connectionError: undefined,
      reconnectAttempt: attempt,
      lastStatus: msg,
      ...(device.type === 'bp_b05' || device.type === 'xiaomi_scale'
        ? { streaming: false, standby: true }
        : { streaming: false }),
    });
  };

  const onReconnected = (msg: string) => {
    enteredStandbyDuringSetup = false;
    setHardwareConnectionStatus(device.type, {
      connectionState: 'connected',
      connectionError: undefined,
      reconnectAttempt: 0,
      lastStatus: msg,
      ...(device.type === 'bp_b05' || device.type === 'xiaomi_scale'
        ? { streaming: true, standby: false }
        : { streaming: true }),
    });
    apiRequest<EquipmentDevice>(`/api/equipment/${device.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        connected: true,
        streaming: true,
        lastError: '',
        lastReadingText: msg,
      }),
    })
      .then((updated) => onDeviceUpdated(updated))
      .catch(() => undefined);
  };

  const onDisconnect = (reason?: string) => {
    handles.delete(device.type);
    const errText = reason || 'BLE-соединение завершено устройством.';
    const chBefore = getSnapshotChannel(device.type);
    const hasCache = Boolean(chBefore.cachedDeviceName);
    if (device.type === 'bp_b05') {
      snapshot.bp = {
        ...snapshot.bp,
        streaming: false,
        standby: false,
        ready: hasCache,
        connectionState: reason ? 'error' : hasCache ? 'ready' : 'disconnected',
        connectionError: reason ? errText : undefined,
        reconnectAttempt: 0,
        lastStatus: errText,
      };
    } else if (device.type === 'xiaomi_scale') {
      snapshot.scale = {
        ...snapshot.scale,
        streaming: false,
        standby: false,
        ready: hasCache,
        connectionState: reason ? 'error' : hasCache ? 'ready' : 'disconnected',
        connectionError: reason ? errText : undefined,
        reconnectAttempt: 0,
        lastStatus: errText,
      };
    } else {
      clearSnapshotChannel(device.type, true);
      setChannelCacheMetadata(device.type, {
        connectionState: reason ? 'error' : hasCache ? 'ready' : 'disconnected',
        connectionError: reason ? errText : undefined,
        reconnectAttempt: 0,
        lastStatus: errText,
      });
    }
    notifyListeners();
    onDisconnectedNotice?.(`${device.name}: ${errText}`);
    apiRequest<EquipmentDevice>(`/api/equipment/${device.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        connected: false,
        streaming: false,
        connectionMode: 'disconnected',
        lastError: errText,
      }),
    })
      .then((updated) => onDeviceUpdated(updated))
      .catch(() => undefined);
  };

  let outcome: { result: BlePairResult; handle?: ActiveHardwareHandle };

  if (transport === 'virtual_test' || (device.type === 'winch_controller' && !params.transportOverride && device.hardwareConfig?.transport === 'virtual_test')) {
    const wc = device.hardwareConfig?.winchConfig || {};
    let simState: WinchDriveState = 'IDLE';
    let simTensionKg = Number((snapshot.winch.tensionKg || 0).toFixed(1));
    let simTargetKg = snapshot.winch.targetKg || 80;
    let simMaxKg = wc.defaultMaxKg ?? snapshot.winch.maxKg ?? 140;
    let simSpeedPct = wc.defaultSpeedPct ?? snapshot.winch.speedPct ?? 35;
    let simAutoLock = wc.autoLock ?? snapshot.winch.autoLock ?? true;
    let simAutoHold = wc.autoHold ?? false;
    let simRopeTravelCm = Number((snapshot.winch.ropeTravelCm || 0).toFixed(1));
    const rampKgPerSec = wc.rampRateKgPerSec ?? 12;
    const hardwareCutoutKg = wc.hardwareSafetyCutoutKg ?? 260;

    snapshot.winch = {
      ...snapshot.winch,
      virtualMode: true,
      hardwareCutoutKg,
      targetKg: simTargetKg,
      maxKg: simMaxKg,
      speedPct: simSpeedPct,
      autoLock: simAutoLock,
      autoHold: simAutoHold,
      driveState: simState,
      tensionKg: simTensionKg,
      motorHz: 0,
      ropeTravelCm: simRopeTravelCm,
    };

    const emitVirtualPacket = () => {
      const motorHz =
        simState === 'UP'
          ? Number((10 + simSpeedPct * 0.4).toFixed(1))
          : simState === 'DOWN'
          ? Number((8 + simSpeedPct * 0.35).toFixed(1))
          : simState === 'FAST_DOWN'
          ? 50.0
          : simState === 'HOLD' && Math.abs(simTargetKg - simTensionKg) > 1.2
          ? Number((12 + simSpeedPct * 0.25).toFixed(1))
          : 0;
      ingestHardwarePacket(
        {
          type: 'winch_controller',
          source: 'virtual_test',
          timestamp: new Date().toISOString(),
          deviceName: 'Виртуальный стенд ПЧ 220 В',
          winchState: simState,
          winchTensionKg: Number(simTensionKg.toFixed(1)),
          winchSpeedPct: simSpeedPct,
          winchMotorHz: motorHz,
          winchRopeTravelCm: Number(simRopeTravelCm.toFixed(1)),
          winchTargetKg: simTargetKg,
          winchMaxKg: simMaxKg,
        },
        onDeviceUpdated
      );
    };

    const dt = 0.2;
    const simTimer = setInterval(() => {
      const rate = Math.max(2, rampKgPerSec) * (simSpeedPct / 50);
      const effectiveLimit = Math.min(simMaxKg, hardwareCutoutKg);
      if (simState === 'UP') {
        simTensionKg = Math.min(hardwareCutoutKg + 5, simTensionKg + rate * dt);
        simRopeTravelCm = Number((simRopeTravelCm + 1.4 * (simSpeedPct / 50) * dt).toFixed(1));
        if ((simAutoLock || simTensionKg >= hardwareCutoutKg) && simTensionKg >= effectiveLimit) {
          simTensionKg = Number(effectiveLimit.toFixed(1));
          simState = 'LOCKED_WEIGHT';
          appendWinchLog(
            'SIM',
            `AUTO_LOCK: достигнут предел ${effectiveLimit} кг -> тормоз зафиксирован`,
            'virtual_test'
          );
        }
      } else if (simState === 'DOWN') {
        simTensionKg = Math.max(0, simTensionKg - rate * 0.9 * dt);
        simRopeTravelCm = Math.max(
          0,
          Number((simRopeTravelCm - 1.2 * (simSpeedPct / 50) * dt).toFixed(1))
        );
      } else if (simState === 'FAST_DOWN') {
        const fastRate = Math.max(18, rate * 2.8);
        simTensionKg = Math.max(0, simTensionKg - fastRate * dt);
        simRopeTravelCm = Math.max(0, Number((simRopeTravelCm - 3.6 * dt).toFixed(1)));
        if (simTensionKg <= 1.5) {
          simTensionKg = 0;
          simState = 'IDLE';
          appendWinchLog('SIM', 'FAST_DOWN_DONE: стропы ослаблены (< 1.5 кг) -> IDLE', 'virtual_test');
        }
      } else if (simState === 'HOLD') {
        if ((simAutoLock || simTensionKg >= hardwareCutoutKg) && simTensionKg > effectiveLimit) {
          simState = 'LOCKED_WEIGHT';
          simAutoHold = false;
          appendWinchLog('SIM', `AUTO_LOCK: превышение предела ${effectiveLimit} кг -> LOCKED`, 'virtual_test');
        } else {
          const diff = simTargetKg - simTensionKg;
          if (Math.abs(diff) > 1.2) {
            const step = Math.sign(diff) * Math.min(Math.abs(diff), rate * 0.65 * dt);
            simTensionKg = Math.max(0, simTensionKg + step);
            simRopeTravelCm = Math.max(0, Number((simRopeTravelCm + Math.sign(diff) * 0.15).toFixed(1)));
          }
        }
      }
      emitVirtualPacket();
    }, 200);

    appendWinchLog('SIM', 'Виртуальный контроллер ПЧ 220 В запущен (200 мс тик)', 'virtual_test');

    outcome = {
      result: {
        success: true,
        deviceName: 'Виртуальный стенд ПЧ 220 В',
        mode: 'virtual_test',
        message: 'Виртуальный контроллер лебёдки 220 В запущен (тестовый режим активен).',
      },
      handle: {
        disconnect: async () => {
          clearInterval(simTimer);
          appendWinchLog('SIM', 'Виртуальный контроллер остановлен', 'virtual_test');
        },
        sendCommand: async (rawCmd: string) => {
          try {
            const parsed = JSON.parse(rawCmd.trim()) as WinchControlCommand & {
              action?: string;
            };
            if (parsed.cmd === 'PING') {
              simTargetKg = parsed.targetKg;
              simMaxKg = parsed.maxKg;
              return;
            }
            if (parsed.cmd === 'WINCH_CONFIG') {
              simTargetKg = parsed.targetKg;
              simMaxKg = parsed.maxKg;
              simAutoLock = parsed.autoLock;
              simAutoHold = parsed.autoHold;
              simSpeedPct = parsed.speedPct;
              if (simAutoHold && simState !== 'ESTOP' && simState !== 'FAST_DOWN') {
                simState = 'HOLD';
              }
              snapshot.winch = {
                ...snapshot.winch,
                targetKg: simTargetKg,
                maxKg: simMaxKg,
                autoLock: simAutoLock,
                autoHold: simAutoHold,
                speedPct: simSpeedPct,
              };
              emitVirtualPacket();
              return;
            }
            if (parsed.cmd === 'WINCH_MOVE') {
              simTargetKg = parsed.targetKg;
              simMaxKg = parsed.maxKg;
              simSpeedPct = parsed.speedPct;
              const act = parsed.action;
              if (act === 'ESTOP') {
                simState = 'ESTOP';
                simAutoHold = false;
                appendWinchLog('SIM', 'ESTOP: питание ПЧ 220 В обесточено, тормоз закрыт', 'virtual_test');
              } else if (act === 'RESET_ESTOP') {
                simState = 'IDLE';
                appendWinchLog('SIM', 'RESET_ESTOP: авария сброшена -> IDLE', 'virtual_test');
              } else if (simState !== 'ESTOP') {
                if (act === 'UP') {
                  if (simAutoLock && simTensionKg >= Math.min(simMaxKg, hardwareCutoutKg)) {
                    simState = 'LOCKED_WEIGHT';
                    appendWinchLog('SIM', 'UP заблокирован автоблоком по целевому весу', 'virtual_test');
                  } else {
                    simState = 'UP';
                  }
                } else if (act === 'DOWN') {
                  simState = 'DOWN';
                } else if (act === 'FAST_DOWN') {
                  simState = 'FAST_DOWN';
                  simAutoHold = false;
                } else if (act === 'HOLD') {
                  simState = 'HOLD';
                  simAutoHold = true;
                } else if (act === 'LOCK_WEIGHT') {
                  simState = 'LOCKED_WEIGHT';
                } else {
                  simState = 'IDLE';
                  simAutoHold = false;
                }
              }
              emitVirtualPacket();
            }
          } catch {
            // ignore non-json test commands
          }
        },
      },
    };
  } else if (transport === 'native_bluetooth') {
    const targetAddr =
      params.nativeAddress ||
      params.nativePort ||
      params.nativeDeviceId ||
      device.hardwareConfig?.nativeAddress ||
      '';
    outcome = await connectNativeBluetoothStream({
      type: device.type,
      deviceId: params.nativeDeviceId || targetAddr,
      deviceName: params.nativeDeviceName || device.hardwareConfig?.lastDeviceName || device.name,
      address: params.nativeAddress || device.hardwareConfig?.nativeAddress,
      addressType: params.nativeAddressType,
      port: params.nativePort,
      protocol: params.nativeProtocol || device.hardwareConfig?.nativeProtocol || 'auto',
      baudRate:
        device.hardwareConfig?.serialBaudRate ||
        (device.type === 'myoblue_emg' ? 1000000 : 115200),
      onPacket: (pkt) => ingestHardwarePacket(pkt, onDeviceUpdated),
      onProgress,
      onStandby,
      onReconnecting,
      onReconnected,
      onDisconnect,
    });
  } else if (transport === 'web_serial') {
    outcome = await connectEsp32WebSerial({
      type: device.type,
      baudRate:
        device.hardwareConfig?.serialBaudRate ||
        (device.type === 'myoblue_emg' ? 1000000 : 115200),
      onPacket: (pkt) => ingestHardwarePacket(pkt, onDeviceUpdated),
      onDisconnect,
    });
  } else if (transport === 'websocket_bridge') {
    const url = params.bridgeUrlOverride || device.hardwareConfig?.bridgeUrl || '';
    outcome = await connectHardwareWebSocketBridge({
      type: device.type,
      url,
      onPacket: (pkt) => ingestHardwarePacket(pkt, onDeviceUpdated),
      onDisconnect,
    });
  } else {
    outcome = await connectRealBleDeviceStream({
      type: device.type,
      nameFilter: device.hardwareConfig?.deviceNameFilter,
      acceptAllDevices: params.acceptAllDevices,
      preferredWebBleDeviceId: params.preferredWebBleDeviceId,
      preferredDeviceName:
        params.preferredDeviceName || device.hardwareConfig?.lastDeviceName,
      silentOnly: params.silentOnly,
      onPacket: (pkt) => ingestHardwarePacket(pkt, onDeviceUpdated),
      onProgress,
      onStandby,
      onReconnecting,
      onReconnected,
      onDisconnect,
    });
  }

  if (outcome.result.success && outcome.handle) {
    handles.set(device.type, outcome.handle);
    const svcSuffix =
      outcome.result.discoveredServices && outcome.result.discoveredServices.length > 0
        ? ` [${outcome.result.discoveredServices.join(', ')}]`
        : '';
    const initialReadingText =
      latestProgressText ||
      outcome.result.message ||
      `Подключён (${outcome.result.deviceName || outcome.result.mode})${svcSuffix} — ожидание пакета...`;

    setChannelCacheMetadata(device.type, {
      ready: false,
      connectionState: enteredStandbyDuringSetup ? 'standby' : 'connected',
      connectionError: undefined,
      reconnectAttempt: 0,
      lastStatus: initialReadingText,
    });

    if (device.type === 'bp_b05') {
      snapshot.bp = {
        ...snapshot.bp,
        streaming: !enteredStandbyDuringSetup,
        standby: enteredStandbyDuringSetup,
        ready: false,
        connectionState: enteredStandbyDuringSetup ? 'standby' : 'connected',
        connectionError: undefined,
        reconnectAttempt: 0,
        lastStatus: initialReadingText,
        source: outcome.result.mode,
      };
      notifyListeners();
    } else if (device.type === 'xiaomi_scale') {
      snapshot.scale = {
        ...snapshot.scale,
        streaming: !enteredStandbyDuringSetup,
        standby: enteredStandbyDuringSetup,
        ready: false,
        connectionState: enteredStandbyDuringSetup ? 'standby' : 'connected',
        connectionError: undefined,
        reconnectAttempt: 0,
        lastStatus: initialReadingText,
        source: outcome.result.mode,
      };
      notifyListeners();
    } else {
      setHardwareConnectionStatus(device.type, {
        connectionState: 'connected',
        connectionError: undefined,
        reconnectAttempt: 0,
        streaming: true,
        lastStatus: initialReadingText,
        source: outcome.result.mode,
      });
    }

    const effectiveTransport = outcome.result.mode;
    await cacheSuccessfulBleConnection({
      device,
      transport: effectiveTransport,
      deviceName:
        outcome.result.deviceName ||
        params.nativeDeviceName ||
        device.hardwareConfig?.lastDeviceName ||
        device.name,
      webBleDeviceId: outcome.result.webBleDeviceId,
      nativeDeviceId: params.nativeDeviceId,
      nativeAddress: params.nativeAddress,
      nativeAddressType: params.nativeAddressType,
      nativePort: params.nativePort,
      nativeProtocol: params.nativeProtocol,
      batteryPct: outcome.result.batteryPct,
      discoveredServices: outcome.result.discoveredServices,
      lastReadingText: initialReadingText,
    });

    const optimisticPatch: Partial<EquipmentDevice> = {
      connected: true,
      streaming: !enteredStandbyDuringSetup,
      connectionMode: effectiveTransport,
      signalQualityPct: 95,
      ...(outcome.result.batteryPct !== undefined
        ? { batteryPct: outcome.result.batteryPct }
        : {}),
      lastError: '',
      lastReadingText: initialReadingText,
      hardwareConfig: {
        ...device.hardwareConfig,
        transport: effectiveTransport,
        ...(params.bridgeUrlOverride ? { bridgeUrl: params.bridgeUrlOverride } : {}),
        ...(params.nativeAddress || params.nativePort || params.nativeDeviceId
          ? { nativeAddress: params.nativePort || params.nativeAddress || params.nativeDeviceId }
          : {}),
        ...(params.nativeProtocol ? { nativeProtocol: params.nativeProtocol } : {}),
        lastDeviceName: outcome.result.deviceName,
      },
    };

    const updated = await apiRequest<EquipmentDevice>(`/api/equipment/${device.id}`, {
      method: 'PATCH',
      body: JSON.stringify(optimisticPatch),
    }).catch(() => ({
      ...device,
      ...optimisticPatch,
      lastSyncAt: new Date().toISOString(),
    }));
    onDeviceUpdated(updated);
  } else if (!params.silentOnly) {
    const ch = getSnapshotChannel(device.type);
    const hasCache = Boolean(ch.cachedDeviceName);
    if (outcome.result.cancelled) {
      setHardwareConnectionStatus(device.type, {
        connectionState: hasCache ? 'ready' : 'disconnected',
        connectionError: undefined,
        reconnectAttempt: 0,
        streaming: false,
        standby: false,
      });
    } else {
      setHardwareConnectionStatus(device.type, {
        connectionState: 'error',
        connectionError: outcome.result.message,
        reconnectAttempt: 0,
        lastStatus: outcome.result.message,
        streaming: false,
        standby: false,
      });
      const updated = await apiRequest<EquipmentDevice>(`/api/equipment/${device.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          connected: false,
          streaming: false,
          connectionMode: 'disconnected',
          lastError: outcome.result.message,
        }),
      }).catch(() => null);
      if (updated) onDeviceUpdated(updated);
    }
  }

  return outcome.result;
}

export async function connectCachedHardwareDevice(params: {
  device: EquipmentDevice;
  onDeviceUpdated: (dev: EquipmentDevice) => void;
  onDisconnectedNotice?: (reason: string) => void;
}): Promise<BlePairResult> {
  const { device, onDeviceUpdated, onDisconnectedNotice } = params;
  const cached = await getBleDeviceCache(device.type);
  const ch = getSnapshotChannel(device.type);

  const transport =
    cached?.transport ||
    ch.cachedTransport ||
    device.hardwareConfig?.transport ||
    'web_bluetooth';

  const cachedName =
    cached?.deviceName || ch.cachedDeviceName || device.hardwareConfig?.lastDeviceName || device.name;

  if (transport === 'native_bluetooth') {
    const addr = cached?.nativeAddress || ch.cachedAddress || device.hardwareConfig?.nativeAddress;
    const devId = cached?.nativeDeviceId || ch.cachedNativeDeviceId || addr;
    const port = cached?.nativePort || (addr && /^COM\d+|^\/dev\//i.test(addr) ? addr : undefined);
    if (!addr && !devId && !port) {
      return {
        success: false,
        mode: 'native_bluetooth',
        deviceName: cachedName,
        message: 'В кэше нет адреса штатного Bluetooth — выберите датчик через «Штатный BT».',
      };
    }
    return connectRealHardwareDevice({
      device,
      transportOverride: 'native_bluetooth',
      nativeDeviceId: devId,
      nativeDeviceName: cachedName,
      nativeAddress: addr,
      nativeAddressType: cached?.nativeAddressType || ch.cachedAddressType,
      nativePort: port,
      nativeProtocol: cached?.nativeProtocol || ch.cachedProtocol || device.hardwareConfig?.nativeProtocol || 'auto',
      onDeviceUpdated,
      onDisconnectedNotice,
    });
  }

  if (transport === 'web_serial' || transport === 'websocket_bridge') {
    return connectRealHardwareDevice({
      device,
      transportOverride: transport,
      bridgeUrlOverride: cached?.bridgeUrl || device.hardwareConfig?.bridgeUrl,
      onDeviceUpdated,
      onDisconnectedNotice,
    });
  }

  return connectRealHardwareDevice({
    device,
    transportOverride: 'web_bluetooth',
    preferredWebBleDeviceId: cached?.webBleDeviceId || ch.cachedWebBleDeviceId,
    preferredDeviceName: cachedName,
    onDeviceUpdated,
    onDisconnectedNotice,
  });
}

let hydrationPromise: Promise<void> | null = null;

export async function hydrateBleDevicesFromCache(
  equipment: EquipmentDevice[],
  onDeviceUpdated?: (dev: EquipmentDevice) => void
): Promise<void> {
  syncHardwareDeviceRegistry(equipment);
  if (hydrationPromise) return hydrationPromise;

  hydrationPromise = (async () => {
    const entries = await getAllBleDeviceCaches();
    const entryMap = new Map<EquipmentType, CachedBleDeviceState>();
    entries.forEach((e) => {
      if (e?.type) entryMap.set(e.type, e);
    });

    // Seed cache from stale persisted equipment records (if any) and normalize stale connected flags locally
    for (const dev of equipment) {
      let cached = entryMap.get(dev.type);
      const hasConfigEvidence =
        Boolean(dev.hardwareConfig?.lastDeviceName) ||
        Boolean(dev.hardwareConfig?.nativeAddress) ||
        Boolean(dev.hardwareConfig?.transport);

      if (
        !cached &&
        dev.connected &&
        hasConfigEvidence &&
        dev.hardwareConfig?.transport !== 'virtual_test' &&
        dev.connectionMode !== 'virtual_test'
      ) {
        const inferredTransport: Exclude<HardwareTransportMode, 'disconnected'> =
          dev.hardwareConfig?.transport ||
          (dev.connectionMode && dev.connectionMode !== 'disconnected'
            ? dev.connectionMode
            : 'web_bluetooth');
        const seeded: CachedBleDeviceState = {
          type: dev.type,
          equipmentId: dev.id,
          deviceName: dev.hardwareConfig?.lastDeviceName || dev.name,
          transport: inferredTransport,
          nativeAddress: dev.hardwareConfig?.nativeAddress,
          nativeProtocol: dev.hardwareConfig?.nativeProtocol,
          deviceNameFilter: dev.hardwareConfig?.deviceNameFilter,
          bridgeUrl: dev.hardwareConfig?.bridgeUrl,
          serialBaudRate: dev.hardwareConfig?.serialBaudRate,
          batteryPct: dev.batteryPct,
          lastReadingText: dev.lastReadingText,
          lastConnectedAt: dev.lastSyncAt || new Date().toISOString(),
          readyOnStartup: true,
          calibration: dev.calibration,
        };
        await saveBleDeviceCache(seeded);
        entryMap.set(dev.type, seeded);
        cached = seeded;
      }

      if (dev.connected && !handles.has(dev.type)) {
        onDeviceUpdated?.({
          ...dev,
          connected: false,
          streaming: false,
          connectionMode: 'disconnected',
          ...(cached
            ? {
                lastReadingText: `Готов к работе (${cached.deviceName})`,
              }
            : dev.type === 'winch_controller'
            ? {
                lastReadingText: 'Готов к виртуальному тестированию (ожидает запуска или проводного подключения)',
              }
            : {}),
        });
      }
    }

    for (const entry of entryMap.values()) {
      if (!handles.has(entry.type) && entry.readyOnStartup) {
        applyCacheEntryToSnapshot(entry);
      }
    }
    notifyListeners();

    // Non-blocking background check for remembered Web Bluetooth devices (zero UI popup)
    const silentTargets = Array.from(entryMap.values()).filter(
      (entry) =>
        entry.readyOnStartup &&
        entry.transport === 'web_bluetooth' &&
        Boolean(entry.webBleDeviceId) &&
        !handles.has(entry.type)
    );

    if (silentTargets.length > 0) {
      void (async () => {
        for (const entry of silentTargets) {
          const matchingDev =
            equipment.find((d) => d.type === entry.type) || deviceRegistry.get(entry.type);
          if (!matchingDev || handles.has(entry.type)) continue;
          await connectRealHardwareDevice({
            device: matchingDev,
            transportOverride: 'web_bluetooth',
            preferredWebBleDeviceId: entry.webBleDeviceId,
            preferredDeviceName: entry.deviceName,
            silentOnly: true,
            onDeviceUpdated: onDeviceUpdated || (() => undefined),
          }).catch(() => undefined);
        }
      })();
    }
  })().finally(() => {
    hydrationPromise = null;
  });

  return hydrationPromise;
}

export async function forgetCachedBleDevice(
  type: EquipmentType,
  device?: EquipmentDevice,
  onDeviceUpdated?: (dev: EquipmentDevice) => void
): Promise<void> {
  await removeBleDeviceCache(type);
  const active = handles.has(type);
  setChannelCacheMetadata(type, {
    ready: false,
    ...(active
      ? {}
      : {
          connectionState: 'disconnected',
          connectionError: undefined,
          reconnectAttempt: 0,
          lastStatus: undefined,
        }),
    cachedDeviceName: undefined,
    cachedTransport: undefined,
    cachedAddress: undefined,
    cachedAddressType: undefined,
    cachedNativeDeviceId: undefined,
    cachedProtocol: undefined,
    cachedWebBleDeviceId: undefined,
    cachedReadingText: undefined,
    lastConnectedAt: undefined,
  });
  notifyListeners();
  if (device && !active) {
    onDeviceUpdated?.({
      ...device,
      connected: false,
      streaming: false,
      lastError: '',
    });
  }
}

export async function clearAllCachedBleDevices(): Promise<void> {
  await clearAllBleDeviceCaches();
  const types: EquipmentType[] = [
    'esp32_limbs',
    'myoblue_emg',
    'wahoo_tickr',
    'xiaomi_scale',
    'bp_b05',
    'winch_controller',
  ];
  types.forEach((t) => {
    const active = handles.has(t);
    setChannelCacheMetadata(t, {
      ready: false,
      ...(active
        ? {}
        : {
            connectionState: 'disconnected',
            connectionError: undefined,
            reconnectAttempt: 0,
            lastStatus: undefined,
          }),
      cachedDeviceName: undefined,
      cachedTransport: undefined,
      cachedAddress: undefined,
      cachedAddressType: undefined,
      cachedNativeDeviceId: undefined,
      cachedProtocol: undefined,
      cachedWebBleDeviceId: undefined,
      cachedReadingText: undefined,
      lastConnectedAt: undefined,
    });
  });
  notifyListeners();
}

export function hasActiveHardwareHandle(type: EquipmentType): boolean {
  return handles.has(type);
}

export async function waitForNextBpReading(opts?: {
  timeoutMs?: number;
  onProgress?: (msg: string) => void;
}): Promise<BleBpMeasurementResult> {
  const nowTime = new Date().toTimeString().slice(0, 5);
  const mode: 'web_bluetooth' | 'native_bluetooth' =
    snapshot.bp.source === 'native_bluetooth' ? 'native_bluetooth' : 'web_bluetooth';
  const handle = handles.get('bp_b05');
  if (!handle) {
    return {
      success: false,
      mode,
      deviceName: 'Тонометр BLE',
      sys: 0,
      dia: 0,
      map: 0,
      pulse: 0,
      measuredAt: nowTime,
      message: 'Тонометр не подключён в активном режиме.',
    };
  }

  const isAlreadyConnected = snapshot.bp.connectionState === 'connected' || snapshot.bp.streaming;
  opts?.onProgress?.(
    isAlreadyConnected
      ? 'Тонометр подключён — нажмите физическую кнопку START или MEM на манжете...'
      : 'Ожидание подключения тонометра — нажмите физическую кнопку START или MEM на манжете...'
  );
  if (!isAlreadyConnected) {
    void handle.reconnect?.().catch(() => false);
  }

  const timeoutMs = opts?.timeoutMs ?? 95000;
  return new Promise((resolve) => {
    let settled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let lastProgressSent = snapshot.bp.lastStatus || '';
    const onSnap = (snap: LiveSensorsSnapshot) => {
      if (settled) return;
      const st = snap.bp.lastStatus;
      if (st && st !== lastProgressSent && (st.startsWith('Манжета:') || st.startsWith('Тонометр ('))) {
        lastProgressSent = st;
        opts?.onProgress?.(st);
      }
    };
    listeners.add(onSnap);
    const cleanupTimers = (timer: ReturnType<typeof setTimeout>) => {
      clearTimeout(timer);
      listeners.delete(onSnap);
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const onPacket = (pkt: LiveHardwarePacket) => {
      if (settled || pkt.type !== 'bp_b05' || !pkt.sys || !pkt.dia) return;
      settled = true;
      cleanupTimers(timer);
      bpWaiters.delete(onPacket);
      const map = pkt.map || Math.round(pkt.dia + (pkt.sys - pkt.dia) / 3);
      const pulse = pkt.pulse || 0;
      const devName = pkt.deviceName || 'Тонометр BLE';
      resolve({
        success: true,
        mode,
        deviceName: devName,
        sys: pkt.sys,
        dia: pkt.dia,
        map,
        pulse,
        batteryPct: pkt.batteryPct,
        measuredAt: new Date().toTimeString().slice(0, 5),
        message: `Считано с тонометра ${devName}: ${pkt.sys}/${pkt.dia} мм рт. ст.${
          pulse ? `, пульс ${pulse} уд/мин` : ''
        }.`,
      });
    };

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanupTimers(timer);
      bpWaiters.delete(onPacket);
      resolve({
        success: false,
        mode,
        deviceName: 'Тонометр BLE',
        sys: 0,
        dia: 0,
        map: 0,
        pulse: 0,
        measuredAt: new Date().toTimeString().slice(0, 5),
        message:
          'Таймаут ожидания замера манжеты (95 сек). Нажмите физическую кнопку START или MEM на тонометре.',
      });
    }, timeoutMs);

    if (handle.reconnect) {
      let attempt = 0;
      pollTimer = setInterval(() => {
        if (settled) return;
        if (snapshot.bp.connectionState === 'connected' || snapshot.bp.streaming) {
          return;
        }
        attempt += 1;
        setHardwareConnectionStatus('bp_b05', {
          connectionState: 'reconnecting',
          reconnectAttempt: attempt,
          lastStatus: `Попытка переподключения (${attempt})...`,
        });
        void handle.reconnect?.().catch(() => false);
      }, 5000);
    }

    bpWaiters.add(onPacket);
  });
}

export function syncEquipmentStandbyFromServer(dev: EquipmentDevice) {
  if (!handles.has(dev.type)) return;
  if (dev.type === 'bp_b05' && dev.connected && !dev.streaming) {
    if (snapshot.bp.streaming || !snapshot.bp.standby || snapshot.bp.connectionState !== 'standby') {
      snapshot.bp = {
        ...snapshot.bp,
        streaming: false,
        standby: true,
        connectionState: 'standby',
        connectionError: undefined,
        lastStatus: dev.lastReadingText || snapshot.bp.lastStatus,
      };
      notifyListeners();
    }
  } else if (dev.type === 'xiaomi_scale' && dev.connected && !dev.streaming) {
    if (snapshot.scale.streaming || !snapshot.scale.standby || snapshot.scale.connectionState !== 'standby') {
      snapshot.scale = {
        ...snapshot.scale,
        streaming: false,
        standby: true,
        connectionState: 'standby',
        connectionError: undefined,
        lastStatus: dev.lastReadingText || snapshot.scale.lastStatus,
      };
      notifyListeners();
    }
  }
}

export interface HardwareConnectionStatusInfo {
  state: HardwareConnectionState;
  label: string;
  detail?: string;
  attempt?: number;
  transportLabel?: string;
}

export function getHardwareConnectionStatus(
  dev: EquipmentDevice,
  liveSnap: LiveSensorsSnapshot = snapshot
): HardwareConnectionStatusInfo {
  const ch =
    dev.type === 'esp32_limbs'
      ? liveSnap.esp32
      : dev.type === 'myoblue_emg'
      ? liveSnap.myoblue
      : dev.type === 'wahoo_tickr'
      ? liveSnap.wahoo
      : dev.type === 'xiaomi_scale'
      ? liveSnap.scale
      : dev.type === 'winch_controller'
      ? liveSnap.winch
      : liveSnap.bp;

  const isStandby =
    (dev.type === 'xiaomi_scale' && Boolean(liveSnap.scale.standby) && !liveSnap.scale.streaming) ||
    (dev.type === 'bp_b05' && Boolean(liveSnap.bp.standby) && !liveSnap.bp.streaming);

  const transportCode =
    (ch as { source?: string }).source ||
    (dev.connectionMode !== 'disconnected' ? dev.connectionMode : undefined) ||
    ch.cachedTransport ||
    dev.hardwareConfig?.transport;

  const transportLabel =
    transportCode === 'virtual_test'
      ? 'Вирт. тест'
      : transportCode === 'native_bluetooth'
      ? 'Штатный BT'
      : transportCode === 'web_serial'
      ? 'USB Serial'
      : transportCode === 'websocket_bridge'
      ? 'Wi-Fi / WS'
      : transportCode === 'http_bridge'
      ? 'HTTP Bridge'
      : transportCode === 'web_bluetooth'
      ? 'Web BLE'
      : undefined;

  if (ch.connectionState === 'reconnecting') {
    const attempt = ch.reconnectAttempt || 1;
    return {
      state: 'reconnecting',
      label: 'Попытка переподключения...',
      detail: ch.lastStatus || `Попытка #${attempt}`,
      attempt,
      transportLabel,
    };
  }

  if (ch.connectionState === 'connecting') {
    return {
      state: 'connecting',
      label: 'Подключение...',
      detail: ch.lastStatus,
      transportLabel,
    };
  }

  if (ch.connectionState === 'error') {
    return {
      state: 'error',
      label: 'Ошибка',
      detail: ch.connectionError || dev.lastError || ch.lastStatus,
      transportLabel,
    };
  }

  if (ch.connectionState === 'standby' || isStandby) {
    return {
      state: 'standby',
      label: 'Ожидание замера',
      detail: ch.lastStatus,
      transportLabel,
    };
  }

  if (ch.connectionState === 'connected' || ch.streaming || dev.connected) {
    return {
      state: 'connected',
      label: 'Подключено',
      detail: ch.lastStatus,
      transportLabel,
    };
  }

  if (dev.lastError && !ch.ready) {
    return {
      state: 'error',
      label: 'Ошибка',
      detail: dev.lastError,
      transportLabel,
    };
  }

  if (ch.connectionState === 'ready' || ch.ready) {
    return {
      state: 'ready',
      label: 'Готов к работе',
      detail: ch.cachedDeviceName ? `${ch.cachedDeviceName}` : undefined,
      transportLabel,
    };
  }

  return {
    state: 'disconnected',
    label: 'Отключено',
    transportLabel,
  };
}

function preserveCacheFields(ch: CachedChannelMetadata): CachedChannelMetadata {
  const ready = Boolean(ch.cachedDeviceName);
  return {
    ready,
    connectionState: ready ? 'ready' : 'disconnected',
    connectionError: undefined,
    reconnectAttempt: 0,
    cachedDeviceName: ch.cachedDeviceName,
    cachedTransport: ch.cachedTransport,
    cachedAddress: ch.cachedAddress,
    cachedAddressType: ch.cachedAddressType,
    cachedNativeDeviceId: ch.cachedNativeDeviceId,
    cachedProtocol: ch.cachedProtocol,
    cachedWebBleDeviceId: ch.cachedWebBleDeviceId,
    cachedReadingText: ch.cachedReadingText,
    lastConnectedAt: ch.lastConnectedAt,
  };
}

function clearSnapshotChannel(type: EquipmentType, preserveCache = true) {
  const base = initialSnapshot();
  if (type === 'esp32_limbs') {
    snapshot.esp32 = preserveCache
      ? { ...base.esp32, ...preserveCacheFields(snapshot.esp32) }
      : base.esp32;
  } else if (type === 'myoblue_emg') {
    snapshot.myoblue = preserveCache
      ? { ...base.myoblue, ...preserveCacheFields(snapshot.myoblue) }
      : base.myoblue;
  } else if (type === 'wahoo_tickr') {
    snapshot.wahoo = preserveCache
      ? { ...base.wahoo, ...preserveCacheFields(snapshot.wahoo) }
      : base.wahoo;
  } else if (type === 'xiaomi_scale') {
    snapshot.scale = preserveCache
      ? { ...base.scale, ...preserveCacheFields(snapshot.scale) }
      : base.scale;
  } else if (type === 'bp_b05') {
    snapshot.bp = preserveCache
      ? { ...base.bp, ...preserveCacheFields(snapshot.bp) }
      : base.bp;
  } else if (type === 'winch_controller') {
    snapshot.winch = {
      ...base.winch,
      feedSessionTelemetry: snapshot.winch.feedSessionTelemetry,
      targetKg: snapshot.winch.targetKg,
      maxKg: snapshot.winch.maxKg,
      speedPct: snapshot.winch.speedPct,
      autoLock: snapshot.winch.autoLock,
      hardwareCutoutKg: snapshot.winch.hardwareCutoutKg,
      commandLog: snapshot.winch.commandLog,
      ...(preserveCache ? preserveCacheFields(snapshot.winch) : {}),
    };
  }
}

export async function disconnectRealHardwareDevice(params: {
  device: EquipmentDevice;
  onDeviceUpdated: (dev: EquipmentDevice) => void;
  silent?: boolean;
}): Promise<void> {
  const handle = handles.get(params.device.type);
  if (handle) {
    handles.delete(params.device.type);
    await handle.disconnect().catch(() => undefined);
  }
  if (params.device.type === 'myoblue_emg') {
    nativeMyoDecoder.reset();
  }
  clearSnapshotChannel(params.device.type, true);
  notifyListeners();

  if (!params.silent) {
    const ch = getSnapshotChannel(params.device.type);
    const updated = await apiRequest<EquipmentDevice>(`/api/equipment/${params.device.id}`, {
      method: 'PATCH',
      body: JSON.stringify({
        connected: false,
        streaming: false,
        connectionMode: 'disconnected',
        lastReadingText: ch.ready
          ? `Готов к работе (${ch.cachedDeviceName})`
          : 'Отключено оператором',
        lastError: '',
      }),
    }).catch(() => ({
      ...params.device,
      connected: false,
      streaming: false,
      connectionMode: 'disconnected' as const,
    }));
    params.onDeviceUpdated(updated);
  }
}

export async function tareEsp32Hardware(params: {
  device: EquipmentDevice;
  onDeviceUpdated: (dev: EquipmentDevice) => void;
}): Promise<string> {
  const handle = handles.get('esp32_limbs');
  if (handle?.sendCommand) {
    await handle.sendCommand('TARE\n').catch(() => undefined);
  }
  const zeroOffsets = {
    lh: snapshot.esp32.rawLh,
    rh: snapshot.esp32.rawRh,
    lf: snapshot.esp32.rawLf,
    rf: snapshot.esp32.rawRf,
  };
  const updated = await apiRequest<EquipmentDevice>(`/api/equipment/${params.device.id}`, {
    method: 'PATCH',
    body: JSON.stringify({
      lastReadingText: '0.0 · 0.0 · 0.0 · 0.0 кг (Ноль откалиброван)',
      hardwareConfig: {
        ...params.device.hardwareConfig,
        transport: params.device.hardwareConfig?.transport || 'web_bluetooth',
        esp32ZeroOffsets: zeroOffsets,
      },
    }),
  });
  deviceRegistry.set('esp32_limbs', updated);
  params.onDeviceUpdated(updated);

  if (snapshot.esp32.streaming) {
    const cal = applyCalibratedEsp32(
      {
        lh: snapshot.esp32.rawLh,
        rh: snapshot.esp32.rawRh,
        lf: snapshot.esp32.rawLf,
        rf: snapshot.esp32.rawRf,
      },
      updated
    );
    snapshot.esp32 = { ...snapshot.esp32, ...cal };
    notifyListeners();
  }
  return `Тензодатчики конечностей обнулены по текущему сигналу (смещения: ЛР ${zeroOffsets.lh}, ПР ${zeroOffsets.rh}, ЛН ${zeroOffsets.lf}, ПН ${zeroOffsets.rf}).`;
}

export type WinchMoveAction =
  | 'UP'
  | 'DOWN'
  | 'HOLD'
  | 'STOP'
  | 'FAST_DOWN'
  | 'LOCK_WEIGHT'
  | 'ESTOP'
  | 'RESET_ESTOP';

export type WinchControlCommand =
  | {
      cmd: 'WINCH_CONFIG';
      voltage: 220;
      targetKg: number;
      maxKg: number;
      autoLock: boolean;
      autoHold: boolean;
      speedPct: number;
    }
  | {
      cmd: 'WINCH_MOVE';
      action: WinchMoveAction;
      targetKg: number;
      maxKg: number;
      speedPct: number;
    }
  | {
      cmd: 'PING';
      targetKg: number;
      maxKg: number;
    };

export async function sendEsp32WinchCommand(
  payload: WinchControlCommand
): Promise<{ sent: boolean; transport?: string }> {
  const winchHandle = handles.get('winch_controller');
  const esp32Handle = handles.get('esp32_limbs');
  const rawJson = JSON.stringify(payload);
  const transportUsed = snapshot.winch.source || snapshot.esp32.source || 'none';

  if (payload.cmd !== 'PING') {
    snapshot.winch = {
      ...snapshot.winch,
      lastCommand: rawJson,
      ...(payload.cmd === 'WINCH_CONFIG'
        ? {
            targetKg: payload.targetKg,
            maxKg: payload.maxKg,
            autoLock: payload.autoLock,
            autoHold: payload.autoHold,
            speedPct: payload.speedPct,
          }
        : {
            targetKg: payload.targetKg,
            maxKg: payload.maxKg,
            speedPct: payload.speedPct,
          }),
    };
    if (winchHandle || esp32Handle) {
      appendWinchLog('TX', rawJson, transportUsed);
    }
    notifyListeners();
  }

  let sent = false;
  if (winchHandle?.sendCommand) {
    await winchHandle.sendCommand(`${rawJson}\n`);
    sent = true;
  }
  if (esp32Handle?.sendCommand) {
    await esp32Handle.sendCommand(`${rawJson}\n`);
    sent = true;
  }
  if (!sent) {
    return { sent: false };
  }
  return {
    sent: true,
    transport: winchHandle ? snapshot.winch.source || 'winch_controller' : snapshot.esp32.source || 'esp32',
  };
}

export function setVirtualWinchFeedSessionTelemetry(enabled: boolean) {
  snapshot.winch = {
    ...snapshot.winch,
    feedSessionTelemetry: enabled,
  };
  notifyListeners();
}

export function resetVirtualWinchTest() {
  snapshot.winch = {
    ...snapshot.winch,
    tensionKg: 0,
    ropeTravelCm: 0,
    motorHz: 0,
    driveState: 'IDLE',
    autoHold: false,
  };
  if (handles.has('winch_controller') && snapshot.winch.virtualMode) {
    void sendEsp32WinchCommand({
      cmd: 'WINCH_MOVE',
      action: 'STOP',
      targetKg: snapshot.winch.targetKg,
      maxKg: snapshot.winch.maxKg,
      speedPct: snapshot.winch.speedPct,
    });
  }
  appendWinchLog('SIM', 'Сброс тестового натяжения в 0.0 кг', 'virtual_test');
  notifyListeners();
}

export function clearWinchCommandLog() {
  snapshot.winch = {
    ...snapshot.winch,
    commandLog: [],
  };
  notifyListeners();
}

export function getLiveSensorsSnapshot(): LiveSensorsSnapshot {
  return snapshot;
}

export function useHardwareTelemetry(): LiveSensorsSnapshot {
  const [state, setState] = useState<LiveSensorsSnapshot>(() => snapshot);
  useEffect(() => {
    listeners.add(setState);
    return () => {
      listeners.delete(setState);
    };
  }, []);
  return state;
}
