import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  BatteryCharging,
  Bluetooth,
  ChevronDown,
  ChevronUp,
  Download,
  FileUp,
  Maximize2,
  Minimize2,
  Monitor,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Smartphone,
  Square,
  Unplug,
  Usb,
  CircleDot,
} from 'lucide-react';
import type { EquipmentDevice, NativeBluetoothProtocol } from '../types';
import { apiRequest } from '../utils/api';
import { getHardwareCapabilities } from '../utils/bluetooth';
import {
  connectRealHardwareDevice,
  disconnectRealHardwareDevice,
  getHardwareConnectionStatus,
  useHardwareTelemetry,
} from '../utils/hardwareManager';
import {
  MYOBLUE_MAX_SENSORS,
  myoBlueRuntime,
  useMyoBlueRuntime,
} from '../utils/myoblueEngine';
import { NativeBluetoothModal } from './NativeBluetoothModal';

interface MyoBlueControlPanelProps {
  device?: EquipmentDevice;
  onDeviceUpdated?: (dev: EquipmentDevice) => void;
  defaultExpanded?: boolean;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  compact?: boolean;
  standaloneMode?: boolean;
}

function buildSvgPath(
  values: number[],
  width: number,
  height: number,
  yMin: number,
  yMax: number
): string {
  if (values.length < 2) return '';
  const span = Math.max(1, yMax - yMin);
  const padY = 6;
  const usableH = height - padY * 2;
  const pts: string[] = [];
  for (let i = 0; i < values.length; i += 1) {
    const x = (i / (values.length - 1)) * width;
    const norm = (values[i] - yMin) / span;
    const clamped = Math.max(0, Math.min(1, norm));
    const y = padY + (1 - clamped) * usableH;
    pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
  }
  return pts.join(' ');
}

export const MyoBlueControlPanel: React.FC<MyoBlueControlPanelProps> = ({
  device,
  onDeviceUpdated,
  defaultExpanded = false,
  collapsed,
  onToggleCollapse,
  compact = false,
  standaloneMode = false,
}) => {
  const [internalExpanded, setInternalExpanded] = useState(defaultExpanded);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const isExpanded = standaloneMode || isFullscreen || (collapsed !== undefined ? !collapsed : internalExpanded);
  const toggleExpanded = () => {
    if (standaloneMode || isFullscreen) return;
    if (onToggleCollapse) {
      onToggleCollapse();
    } else {
      setInternalExpanded((v) => !v);
    }
  };

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen]);

  const rt = useMyoBlueRuntime();
  const liveSensors = useHardwareTelemetry();
  const caps = useMemo(() => getHardwareCapabilities(), []);
  const binInputRef = useRef<HTMLInputElement | null>(null);

  const [busy, setBusy] = useState(false);
  const [savingDb, setSavingDb] = useState(false);
  const [nativePickerOpen, setNativePickerOpen] = useState(false);

  const hasDesktopWindowApi =
    typeof window !== 'undefined' && Boolean(window.praviloDesktop?.openMyoBlueWindow);
  const standaloneHref = useMemo(() => {
    if (typeof window === 'undefined') return '?window=myoblue';
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('window', 'myoblue');
      return url.toString();
    } catch {
      return '?window=myoblue';
    }
  }, []);

  const handleOpenSecondMonitor = async () => {
    if (!window.praviloDesktop?.openMyoBlueWindow) return;
    try {
      const res = await window.praviloDesktop.openMyoBlueWindow();
      if (res?.ok) {
        myoBlueRuntime.addLog(
          res.onSecondaryDisplay
            ? `Окно MYOblue-GUI открыто на втором мониторе (экранов: ${res.displayCount})`
            : 'Открыто отдельное окно MYOblue-GUI (перетащите его на нужный монитор)'
        );
      }
    } catch {
      myoBlueRuntime.addLog('Не удалось открыть отдельное окно MYOblue-GUI.');
    }
  };

  const cfg = rt.config;
  const connStatus = device
    ? getHardwareConnectionStatus(device, liveSensors)
    : {
        state: liveSensors.myoblue.streaming ? ('connected' as const) : ('disconnected' as const),
        label: liveSensors.myoblue.streaming ? 'Подключено' : 'Отключено',
      };
  const isHardwareConnected =
    connStatus.state === 'connected' ||
    connStatus.state === 'reconnecting' ||
    connStatus.state === 'connecting';

  const ch1 = rt.channels[0];
  const ch2 = rt.channels[1];
  const totalContractions = rt.channels.reduce((acc, c) => acc + c.contractionCount, 0);

  const handleConnectTransport = async (
    transport: 'web_serial' | 'web_bluetooth' | 'native_bluetooth',
    nativeSel?: {
      deviceId: string;
      deviceName: string;
      address: string;
      addressType?: 'public' | 'random' | 'unspecified';
      port?: string;
      protocol: NativeBluetoothProtocol;
    }
  ) => {
    if (!device) {
      myoBlueRuntime.addLog('Устройство миографии не найдено в конфигурации студии.');
      return;
    }
    if (transport === 'native_bluetooth' && !nativeSel) {
      setNativePickerOpen(true);
      return;
    }
    setBusy(true);
    try {
      const res = await connectRealHardwareDevice({
        device,
        transportOverride: transport,
        nativeDeviceId: nativeSel?.deviceId,
        nativeDeviceName: nativeSel?.deviceName,
        nativeAddress: nativeSel?.address,
        nativeAddressType: nativeSel?.addressType,
        nativePort: nativeSel?.port,
        nativeProtocol: nativeSel?.protocol,
        onDeviceUpdated: onDeviceUpdated || (() => undefined),
        onDisconnectedNotice: (msg) => myoBlueRuntime.addLog(`Отключение: ${msg}`),
      });
      myoBlueRuntime.addLog(res.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnectHardware = async () => {
    if (!device) return;
    setBusy(true);
    try {
      await disconnectRealHardwareDevice({
        device,
        onDeviceUpdated: onDeviceUpdated || (() => undefined),
      });
      myoBlueRuntime.addLog('Миодатчики отключены оператором.');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveToEquipment = async () => {
    if (!device || !onDeviceUpdated) return;
    setSavingDb(true);
    try {
      const updated = await apiRequest<EquipmentDevice>(`/api/equipment/${device.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          hardwareConfig: {
            ...device.hardwareConfig,
            transport: device.hardwareConfig?.transport || 'web_bluetooth',
            serialBaudRate: device.hardwareConfig?.serialBaudRate || 1000000,
            myoblueConfig: cfg,
          },
        }),
      });
      onDeviceUpdated(updated);
      myoBlueRuntime.addLog('Конфигурация MYOblue-GUI сохранена в базу оборудования.');
    } catch {
      myoBlueRuntime.addLog('Не удалось сохранить конфигурацию на сервер (сохранено локально).');
    } finally {
      setSavingDb(false);
    }
  };

  const handleBinUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buf = await file.arrayBuffer();
    myoBlueRuntime.loadBinPlayback(file.name, new Uint8Array(buf));
    e.target.value = '';
  };

  const handleDownloadTxt = () => {
    myoBlueRuntime.requestDownloadRecorded('txt');
  };

  const handleDownloadBin = () => {
    myoBlueRuntime.requestDownloadRecorded('bin');
  };

  const yMin = cfg.rawEmg ? -cfg.yRangeUv : 0;
  const yMax = cfg.yRangeUv;
  const maxBarUv = Math.max(200, ...rt.channels.map((c) => c.currentRmsUv * 2), cfg.yRangeUv * 0.6);
  const maxFftMag = Math.max(10, ...rt.fftMagnitudes);

  const isExpandedView = isFullscreen || standaloneMode;

  const panelBody = (
    <div
      className={
        standaloneMode
          ? 'h-screen w-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden'
          : isFullscreen
          ? 'fixed inset-0 z-[70] flex flex-col bg-slate-950 text-slate-100 overflow-hidden'
          : 'rounded-xl st-surface border st-border overflow-hidden'
      }
    >
      {/* Collapsible Header Bar */}
      <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 bg-slate-900 text-slate-100 shrink-0">
        {standaloneMode || isFullscreen ? (
          <div className="flex items-center gap-2 text-left min-w-0">
            <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
            <div className="min-w-0 flex items-center gap-2">
              <span className="text-xs sm:text-sm font-semibold truncate">
                Контрольная панель MYOblue-GUI (ELEMYO · 1000 Гц · 1–8 каналов)
              </span>
              {standaloneMode && (
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded border border-cyan-500/40 bg-cyan-950/50 text-cyan-300 text-[10px] font-mono">
                  <Monitor className="w-3 h-3" />
                  2-й монитор
                </span>
              )}
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={toggleExpanded}
            className="flex items-center gap-2 text-left cursor-pointer group min-w-0"
          >
            {isExpanded ? (
              <ChevronUp className="w-4 h-4 text-cyan-400 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-cyan-400 shrink-0" />
            )}
            <Activity className="w-4 h-4 text-cyan-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-semibold truncate group-hover:text-cyan-300 transition-colors">
                Контрольная панель MYOblue-GUI (ELEMYO · 1000 Гц · 1–8 каналов)
              </div>
            </div>
          </button>
        )}

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
          <span
            className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded border ${
              isHardwareConnected || rt.playbackMode
                ? 'border-emerald-500/60 bg-emerald-950/60 text-emerald-300'
                : 'border-slate-700 bg-slate-800 text-slate-300'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isHardwareConnected || rt.playbackMode ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
              }`}
            />
            <span>{rt.playbackMode ? 'Воспроизведение .bin' : connStatus.label}</span>
          </span>

          <span className="px-2 py-0.5 rounded border border-slate-700 bg-slate-800 text-cyan-300">
            Каналов: {cfg.sensorsNumber} · {cfg.bandPassFilter ? `${cfg.bandPassLowHz}–${cfg.bandPassHighHz} Гц` : 'Без полос. фильтра'}
            {cfg.bandStopFilter ? ` · Режектор ${cfg.bandStopFreqHz} Гц` : ''}
          </span>

          {ch1 && (
            <span className="px-2 py-0.5 rounded border border-slate-700 bg-slate-800 text-slate-200">
              К1: {ch1.currentRmsUv.toFixed(0)} мкВ
              {ch2 ? ` · К2: ${ch2.currentRmsUv.toFixed(0)} мкВ` : ''}
            </span>
          )}

          {ch1?.batteryV ? (
            <span
              className={`px-2 py-0.5 rounded border ${
                ch1.batteryV > 2.5
                  ? 'border-emerald-500/50 bg-emerald-950/50 text-emerald-300'
                  : 'border-rose-500/60 bg-rose-950/50 text-rose-300'
              }`}
            >
              {ch1.batteryV.toFixed(2)} В
            </span>
          ) : null}

          <span className="px-2 py-0.5 rounded border border-slate-700 bg-slate-800 text-amber-300">
            Сокращений: {totalContractions}
          </span>

          {!standaloneMode && (
            <>
              <button
                type="button"
                onClick={() => setIsFullscreen((v) => !v)}
                title={isFullscreen ? 'Выйти из полноэкранного режима (Esc)' : 'Открыть панель миодатчиков на весь экран'}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer transition-colors ${
                  isFullscreen
                    ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                    : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-white'
                }`}
              >
                {isFullscreen ? (
                  <>
                    <Minimize2 className="w-3 h-3 text-cyan-300" />
                    <span>Свернуть</span>
                  </>
                ) : (
                  <>
                    <Maximize2 className="w-3 h-3 text-cyan-300" />
                    <span>На весь экран</span>
                  </>
                )}
              </button>

              {hasDesktopWindowApi ? (
                <button
                  type="button"
                  onClick={handleOpenSecondMonitor}
                  title="Открыть панель миодатчиков в отдельном окне (автоматически на 2-м мониторе, если подключён)"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-cyan-300 cursor-pointer transition-colors"
                >
                  <Monitor className="w-3 h-3 text-cyan-300" />
                  <span>2-й монитор</span>
                </button>
              ) : (
                <a
                  href={standaloneHref}
                  target="etalon_myoblue_monitor"
                  rel="noopener noreferrer"
                  title="Открыть панель миодатчиков в отдельном окне браузера для вывода на второй монитор"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700 hover:text-cyan-300 transition-colors"
                >
                  <Monitor className="w-3 h-3 text-cyan-300" />
                  <span>2-й монитор</span>
                </a>
              )}
            </>
          )}
        </div>
      </div>

      {/* Expandable MYOblue-GUI Developer Body (always scrollable across inline, fullscreen & 2nd-monitor modes) */}
      {isExpanded && (
        <div
          className={`${
            isExpandedView
              ? 'flex-1 min-h-0 p-4 overflow-y-auto overscroll-contain'
              : compact
              ? 'p-3 max-h-[54vh] overflow-y-auto overscroll-contain'
              : 'p-4 max-h-[72vh] overflow-y-auto overscroll-contain'
          } space-y-3 bg-slate-950 text-slate-100 border-t border-slate-800`}
        >
          {/* ROW 1: Hardware Connect, Pause, Refresh, Record, .bin Playback */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-800">
            <div className="flex flex-wrap items-center gap-1.5">
              {!isHardwareConnected ? (
                <>
                  <button
                    type="button"
                    disabled={busy || !device}
                    onClick={() => handleConnectTransport('web_serial')}
                    title={
                      caps.webSerial
                        ? 'Подключить USB-приёмник ELEMYO (1 000 000 бод, кадры 246 байт)'
                        : 'Последовательный порт браузера доступен в Chrome / Edge на ПК'
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Usb className="w-3.5 h-3.5" />
                    <span>USB-приёмник (1 Мбит/с)</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy || !device}
                    onClick={() => handleConnectTransport('web_bluetooth')}
                    title={
                      caps.webBluetooth
                        ? 'Прямое подключение по Bluetooth (браузер)'
                        : 'Bluetooth в браузере недоступен — используйте USB или Штатный Bluetooth'
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Bluetooth className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Bluetooth (браузер)</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy || !device}
                    onClick={() => handleConnectTransport('native_bluetooth')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Smartphone className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Штатный Bluetooth</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDisconnectHardware}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-rose-500/60 bg-rose-950/40 text-rose-200 hover:bg-rose-900/50 text-xs font-medium cursor-pointer disabled:opacity-50"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>Отключить датчик</span>
                </button>
              )}

              <div className="h-5 w-px bg-slate-800 mx-0.5 hidden sm:block" />

              <button
                type="button"
                onClick={() => myoBlueRuntime.setPaused(!rt.paused)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  rt.paused
                    ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                    : 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200'
                }`}
              >
                {rt.paused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                <span>{rt.paused ? 'Продолжить' : 'Пауза'}</span>
              </button>

              <button
                type="button"
                onClick={() => myoBlueRuntime.refresh()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
                <span>Обновить</span>
              </button>
            </div>

            {/* Record & .bin Playback */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  rt.recording ? myoBlueRuntime.stopRecording() : myoBlueRuntime.startRecording()
                }
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer ${
                  rt.recording
                    ? 'border-red-500 bg-red-600/25 text-red-200 animate-pulse'
                    : 'border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200'
                }`}
              >
                {rt.recording ? <Square className="w-3.5 h-3.5 fill-current" /> : <CircleDot className="w-3.5 h-3.5 text-red-400" />}
                <span>{rt.recording ? `Стоп (${rt.recordedRowsCount})` : 'Запись'}</span>
              </button>

              {rt.recordedRowsCount > 0 && !rt.recording && (
                <>
                  <button
                    type="button"
                    onClick={handleDownloadTxt}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-emerald-600/60 bg-emerald-950/40 text-emerald-300 text-xs font-mono cursor-pointer hover:bg-emerald-900/50"
                  >
                    <Download className="w-3 h-3" />
                    <span>Скачать .txt</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadBin}
                    className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-cyan-600/60 bg-cyan-950/40 text-cyan-300 text-xs font-mono cursor-pointer hover:bg-cyan-900/50"
                  >
                    <Download className="w-3 h-3" />
                    <span>Скачать .bin</span>
                  </button>
                </>
              )}

              <input
                ref={binInputRef}
                type="file"
                accept=".bin"
                onChange={handleBinUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => binInputRef.current?.click()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5 text-amber-400" />
                <span>Открыть .bin</span>
              </button>

              {rt.playbackMode && (
                <button
                  type="button"
                  onClick={() => myoBlueRuntime.stopPlayback()}
                  className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-rose-500/60 bg-rose-950/40 text-rose-200 text-xs cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Стоп .bin</span>
                </button>
              )}
            </div>
          </div>

          {/* Playback Scrub Slider */}
          {rt.playbackMode && (
            <div className="flex items-center gap-3 px-3 py-1.5 rounded-lg bg-slate-900 border border-slate-800 text-xs font-mono">
              <span className="text-amber-300 truncate max-w-[200px]">{rt.playbackFileName}</span>
              <input
                type="range"
                min={0}
                max={100}
                value={rt.playbackProgressPct}
                onChange={(e) => myoBlueRuntime.seekPlaybackPct(Number(e.target.value))}
                className="flex-1 accent-cyan-500 cursor-pointer"
              />
              <span className="text-slate-300 w-10 text-right">{rt.playbackProgressPct}%</span>
            </div>
          )}

          {/* ROW 2: Official config.ini & DSP Signal Controls */}
          <div className="p-2.5 rounded-lg bg-slate-900/90 border border-slate-800 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs">
            <div className="flex items-center gap-1.5">
              <span className="text-slate-400">Датчики:</span>
              <select
                value={cfg.sensorsNumber}
                onChange={(e) =>
                  myoBlueRuntime.updateConfig({ sensorsNumber: Number(e.target.value) })
                }
                className="px-2 py-1 rounded border border-slate-700 bg-slate-950 font-mono text-cyan-300"
              >
                {Array.from({ length: MYOBLUE_MAX_SENSORS }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.rawEmg}
                onChange={(e) =>
                  myoBlueRuntime.updateConfig({
                    rawEmg: e.target.checked,
                    ...(e.target.checked ? { rectification: false } : {}),
                  })
                }
                className="accent-cyan-500"
              />
              <span className="font-mono text-cyan-300">Сырой ЭМГ</span>
            </label>

            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={cfg.rectification}
                onChange={(e) =>
                  myoBlueRuntime.updateConfig({
                    rectification: e.target.checked,
                    ...(e.target.checked ? { rawEmg: false } : {}),
                  })
                }
                className="accent-cyan-500"
              />
              <span className="font-mono text-sky-300">Выпрямление</span>
            </label>

            <div className="flex items-center gap-1.5">
              <label className="inline-flex items-center gap-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={cfg.envelope}
                  onChange={(e) => myoBlueRuntime.updateConfig({ envelope: e.target.checked })}
                  className="accent-red-500"
                />
                <span className="font-mono text-red-400">Огибающая</span>
              </label>
              <span className="text-[11px] text-slate-400" title="Коэффициент сглаживания огибающей">
                Сглаж. α:
              </span>
              <input
                type="number"
                step="0.01"
                min={0}
                max={0.99}
                value={cfg.envelopeSmoothingCoefficient}
                onChange={(e) =>
                  myoBlueRuntime.updateConfig({
                    envelopeSmoothingCoefficient: Number(e.target.value),
                  })
                }
                className="w-14 px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-xs"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <label
                className="inline-flex items-center gap-1 cursor-pointer"
                title="Среднеквадратичное значение (СКЗ / RMS)"
              >
                <input
                  type="checkbox"
                  checked={cfg.rms}
                  onChange={(e) => myoBlueRuntime.updateConfig({ rms: e.target.checked })}
                  className="accent-emerald-500"
                />
                <span className="font-mono text-emerald-400">СКЗ</span>
              </label>
              <span className="text-[11px] text-slate-400" title="Интервал усреднения в секундах">
                Окно (с):
              </span>
              <input
                type="number"
                step="0.1"
                min={0.05}
                max={10}
                value={cfg.rmsIntervalSec}
                onChange={(e) =>
                  myoBlueRuntime.updateConfig({ rmsIntervalSec: Number(e.target.value) })
                }
                className="w-14 px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-xs"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <label
                className="inline-flex items-center gap-1 cursor-pointer"
                title="Режекторный фильтр сетевой помехи 50/60 Гц"
              >
                <input
                  type="checkbox"
                  checked={cfg.bandStopFilter}
                  onChange={(e) =>
                    myoBlueRuntime.updateConfig({ bandStopFilter: e.target.checked })
                  }
                  className="accent-amber-500"
                />
                <span className="font-mono text-amber-300">Режекторный</span>
              </label>
              <select
                value={cfg.bandStopFreqHz}
                onChange={(e) =>
                  myoBlueRuntime.updateConfig({
                    bandStopFreqHz: Number(e.target.value) === 60 ? 60 : 50,
                  })
                }
                className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-xs"
              >
                <option value={50}>50 Гц</option>
                <option value={60}>60 Гц</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label
                className="inline-flex items-center gap-1 cursor-pointer"
                title="Полосовой фильтр частот сигнала (Гц)"
              >
                <input
                  type="checkbox"
                  checked={cfg.bandPassFilter}
                  onChange={(e) =>
                    myoBlueRuntime.updateConfig({ bandPassFilter: e.target.checked })
                  }
                  className="accent-cyan-500"
                />
                <span className="font-mono text-cyan-300">Полосовой</span>
              </label>
              <input
                type="number"
                min={1}
                max={480}
                value={cfg.bandPassLowHz}
                onChange={(e) =>
                  myoBlueRuntime.updateConfig({ bandPassLowHz: Number(e.target.value) || 2 })
                }
                title="Нижняя частота среза (Гц)"
                className="w-12 px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-xs"
              />
              <span className="text-slate-500">–</span>
              <input
                type="number"
                min={10}
                max={490}
                value={cfg.bandPassHighHz}
                onChange={(e) =>
                  myoBlueRuntime.updateConfig({ bandPassHighHz: Number(e.target.value) || 480 })
                }
                title="Верхняя частота среза (Гц)"
                className="w-14 px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-xs"
              />
              <span className="text-[11px] text-slate-400">Гц</span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-slate-400">Шкала Y:</span>
              <select
                value={cfg.yRangeUv}
                onChange={(e) =>
                  myoBlueRuntime.updateConfig({ yRangeUv: Number(e.target.value) })
                }
                className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-xs"
              >
                <option value={500}>±500 мкВ</option>
                <option value={1000}>±1000 мкВ</option>
                <option value={2000}>±2000 мкВ</option>
                <option value={2500}>±2500 мкВ</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5 ml-auto">
              <button
                type="button"
                onClick={() => myoBlueRuntime.resetConfigToDefaults()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-700 bg-slate-950 hover:bg-slate-800 text-[11px] cursor-pointer"
                title="Сбросить все параметры к заводским настройкам MYOblue-GUI"
              >
                <RotateCcw className="w-3 h-3 text-slate-400" />
                <span>Сброс настроек</span>
              </button>
              {device && onDeviceUpdated && (
                <button
                  type="button"
                  disabled={savingDb}
                  onClick={handleSaveToEquipment}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-cyan-600/60 bg-cyan-950/40 hover:bg-cyan-900/50 text-cyan-300 text-[11px] cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3 h-3" />
                  <span>{savingDb ? '...' : 'Сохранить'}</span>
                </button>
              )}
            </div>
          </div>

          {/* MAIN WORKSPACE: Left Oscilloscopes + Right Histogram, FFT, Log */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3">
            {/* LEFT: Stacked Multi-Channel EMG Oscilloscopes */}
            <div className="xl:col-span-8 space-y-2">
              {rt.channels.map((ch) => {
                const trigNormY =
                  6 +
                  (1 - Math.max(0, Math.min(1, (ch.triggerValueUv - yMin) / Math.max(1, yMax - yMin)))) *
                    (96 - 12);
                const sigPath = buildSvgPath(ch.signalSeriesUv, 600, 96, yMin, yMax);
                const rectPath = buildSvgPath(ch.rectSeriesUv, 600, 96, yMin, yMax);
                const envPath = buildSvgPath(ch.envelopeSeriesUv, 600, 96, yMin, yMax);
                const rmsPath = buildSvgPath(ch.rmsSeriesUv, 600, 96, yMin, yMax);

                return (
                  <div
                    key={ch.sensorIndex}
                    className="rounded-lg bg-slate-900 border border-slate-800 p-2.5 space-y-1.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                      <div className="flex items-center gap-2">
                        <span
                          style={{ backgroundColor: ch.color }}
                          className="px-2 py-0.5 rounded font-bold text-white shadow-sm"
                        >
                          Датчик №{ch.sensorIndex + 1}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border ${
                            ch.batteryV > 2.5
                              ? 'border-emerald-600/50 bg-emerald-950/40 text-emerald-300'
                              : ch.batteryV > 0
                              ? 'border-rose-600/60 bg-rose-950/50 text-rose-300'
                              : 'border-slate-700 text-slate-400'
                          }`}
                        >
                          <BatteryCharging className="w-3 h-3" />
                          <span>Заряд: {ch.batteryV > 0 ? `${ch.batteryV.toFixed(2)} В` : '—'}</span>
                        </span>
                        <span className="text-emerald-400">
                          СКЗ: {ch.currentRmsUv.toFixed(0)} мкВ
                        </span>
                        <span className="text-red-400">
                          Огиб.: {ch.currentEnvelopeUv.toFixed(0)} мкВ
                        </span>
                        <span className="text-slate-400 hidden sm:inline">
                          Пик: {ch.peakUv.toFixed(0)} мкВ
                        </span>
                      </div>

                      <div className="flex items-center gap-2">
                        <label className="inline-flex items-center gap-1 text-amber-300">
                          <span>Триггер:</span>
                          <input
                            type="number"
                            min={10}
                            max={2500}
                            step={10}
                            value={ch.triggerValueUv}
                            onChange={(e) =>
                              myoBlueRuntime.setTriggerValue(ch.sensorIndex, Number(e.target.value))
                            }
                            className="w-16 px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 text-amber-300 text-xs font-mono"
                          />
                          <span className="text-slate-400">мкВ</span>
                        </label>
                        <button
                          type="button"
                          onClick={() => myoBlueRuntime.resetContractions(ch.sensorIndex)}
                          title="Сбросить счётчик сокращений канала"
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border cursor-pointer ${
                            ch.triggerActive
                              ? 'border-amber-400 bg-amber-500/20 text-amber-200 font-bold'
                              : 'border-slate-700 bg-slate-950 text-slate-200 hover:bg-slate-800'
                          }`}
                        >
                          <span>Сокращ.: {ch.contractionCount}</span>
                        </button>
                      </div>
                    </div>

                    <div className="rounded bg-[#060b16] border border-slate-800/90 overflow-hidden relative">
                      <svg viewBox="0 0 600 96" className="w-full h-24 block" preserveAspectRatio="none">
                        {/* Grid lines */}
                        <line x1="0" y1="24" x2="600" y2="24" stroke="#1e293b" strokeWidth="0.7" />
                        <line x1="0" y1="48" x2="600" y2="48" stroke="#334155" strokeWidth="0.8" />
                        <line x1="0" y1="72" x2="600" y2="72" stroke="#1e293b" strokeWidth="0.7" />
                        {/* Trigger threshold */}
                        <line
                          x1="0"
                          y1={trigNormY}
                          x2="600"
                          y2={trigNormY}
                          stroke="#f59e0b"
                          strokeWidth="1"
                          strokeDasharray="4 3"
                          opacity="0.75"
                        />
                        {sigPath && (
                          <polyline fill="none" stroke="#06b6d4" strokeWidth="1.2" points={sigPath} />
                        )}
                        {rectPath && (
                          <polyline fill="none" stroke="#38bdf8" strokeWidth="1.2" points={rectPath} />
                        )}
                        {envPath && (
                          <polyline fill="none" stroke="#ef4444" strokeWidth="1.5" points={envPath} />
                        )}
                        {rmsPath && (
                          <polyline fill="none" stroke="#10b981" strokeWidth="1.8" points={rmsPath} />
                        )}
                      </svg>
                      <div className="absolute right-1.5 top-1 text-[9px] font-mono text-slate-500 pointer-events-none">
                        +{yMax} мкВ
                      </div>
                      <div className="absolute right-1.5 bottom-0.5 text-[9px] font-mono text-slate-500 pointer-events-none">
                        {yMin} мкВ
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* RIGHT: Histogram (RMS×2), 0..500 Hz FFT Spectrum, Console */}
            <div className="xl:col-span-4 flex flex-col gap-2.5">
              {/* Bar Histogram */}
              <div className="rounded-lg bg-slate-900 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-200">Гистограмма активности (СКЗ × 2)</span>
                  <span className="font-mono text-[10px] text-slate-400">мкВ</span>
                </div>
                <div className="h-28 flex items-end gap-2 px-2 pt-3 pb-1 rounded bg-[#060b16] border border-slate-800">
                  {rt.channels.map((ch) => {
                    const barUv = Math.round(ch.currentRmsUv * 2);
                    const pct = Math.max(3, Math.min(100, (barUv / maxBarUv) * 100));
                    return (
                      <div key={ch.sensorIndex} className="flex-1 flex flex-col items-center justify-end h-full gap-1">
                        <span className="text-[10px] font-mono text-slate-300 tabular-nums">
                          {barUv}
                        </span>
                        <div className="w-full flex-1 flex items-end">
                          <div
                            style={{
                              height: `${pct}%`,
                              backgroundColor: ch.color,
                            }}
                            className="w-full rounded-t transition-all duration-100"
                          />
                        </div>
                        <span className="text-[10px] font-mono text-slate-400">
                          №{ch.sensorIndex + 1}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* FFT Spectrum 0..500 Hz */}
              <div className="rounded-lg bg-slate-900 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-slate-200">Спектр БПФ (0–500 Гц)</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] text-cyan-300">
                      Пик: {rt.fftDominantHz} Гц
                    </span>
                    <select
                      value={cfg.selectedFftSensor}
                      onChange={(e) =>
                        myoBlueRuntime.updateConfig({ selectedFftSensor: Number(e.target.value) })
                      }
                      className="px-1.5 py-0.5 rounded border border-slate-700 bg-slate-950 font-mono text-[11px] text-slate-200"
                    >
                      {rt.channels.map((c) => (
                        <option key={c.sensorIndex} value={c.sensorIndex}>
                          Датчик №{c.sensorIndex + 1}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="h-28 rounded bg-[#060b16] border border-slate-800 p-1">
                  <svg viewBox="0 0 256 80" className="w-full h-full" preserveAspectRatio="none">
                    {rt.fftMagnitudes.map((mag, idx) => {
                      const h = Math.max(1, (mag / maxFftMag) * 74);
                      return (
                        <rect
                          key={idx}
                          x={idx * 2}
                          y={80 - h}
                          width="1.6"
                          height={h}
                          fill="#22d3ee"
                          opacity="0.85"
                        />
                      );
                    })}
                  </svg>
                </div>
                <div className="flex justify-between text-[9px] font-mono text-slate-500">
                  <span>0 Гц</span>
                  <span>125 Гц</span>
                  <span>250 Гц</span>
                  <span>375 Гц</span>
                  <span>500 Гц</span>
                </div>
              </div>

              {/* Developer Console Log */}
              <div className="rounded-lg bg-[#060b16] border border-slate-800 p-2.5 flex-1 min-h-[100px] max-h-40 overflow-y-auto font-mono text-[10px] space-y-1">
                {rt.logs.map((entry, idx) => (
                  <div key={idx} className="text-slate-300 leading-snug">
                    <span className="text-cyan-400">[{entry.ts}]</span> {entry.text}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {nativePickerOpen && device && (
        <NativeBluetoothModal
          device={device}
          titleOverride="Подключить миодатчики через штатный Bluetooth"
          onClose={() => setNativePickerOpen(false)}
          onSelectDevice={async (sel) => {
            setNativePickerOpen(false);
            await handleConnectTransport('native_bluetooth', sel);
          }}
        />
      )}
    </div>
  );

  if (isFullscreen && !standaloneMode && typeof document !== 'undefined') {
    return createPortal(panelBody, document.body);
  }

  return panelBody;
};
