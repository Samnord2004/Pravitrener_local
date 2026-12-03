import React, { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  Play,
  RotateCcw,
  ShieldAlert,
  Square,
  Trash2,
  Unplug,
  Usb,
  Wifi,
  Zap,
} from 'lucide-react';
import type { EquipmentDevice, WinchDriveState } from '../types';
import { getHardwareCapabilities } from '../utils/bluetooth';
import {
  clearWinchCommandLog,
  connectRealHardwareDevice,
  disconnectRealHardwareDevice,
  getHardwareConnectionStatus,
  resetVirtualWinchTest,
  sendEsp32WinchCommand,
  setVirtualWinchFeedSessionTelemetry,
  useHardwareTelemetry,
  type WinchMoveAction,
} from '../utils/hardwareManager';

interface WinchControllerPanelProps {
  device?: EquipmentDevice;
  onDeviceUpdated: (dev: EquipmentDevice) => void;
  defaultExpanded?: boolean;
}

function stateLabelRu(state: WinchDriveState): { text: string; accentClass: string } {
  switch (state) {
    case 'UP':
      return { text: 'НАБОР ТЯГИ (ВВЕРХ)', accentClass: 'text-cyan-700 dark:text-cyan-300' };
    case 'DOWN':
      return { text: 'СПУСК (ВНИЗ)', accentClass: 'text-sky-700 dark:text-sky-300' };
    case 'HOLD':
      return { text: 'АВТОКОРРЕКЦИЯ ВЕСА', accentClass: 'text-emerald-700 dark:text-emerald-300' };
    case 'LOCKED_WEIGHT':
      return { text: 'АВТОБЛОК (ЦЕЛЬ ДОСТИГНУТА)', accentClass: 'text-amber-700 dark:text-amber-300' };
    case 'FAST_DOWN':
      return { text: 'БЫСТРЫЙ СПУСК', accentClass: 'text-orange-700 dark:text-orange-300' };
    case 'ESTOP':
      return { text: 'АВАРИЙНЫЙ СТОП 220В', accentClass: 'text-rose-700 dark:text-rose-400' };
    default:
      return { text: 'ТОРМОЗ ЗАФИКСИРОВАН', accentClass: 'st-muted' };
  }
}

export const WinchControllerPanel: React.FC<WinchControllerPanelProps> = ({
  device,
  onDeviceUpdated,
  defaultExpanded = true,
}) => {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const liveSensors = useHardwareTelemetry();
  const caps = getHardwareCapabilities();
  const winch = liveSensors.winch;

  if (!device) return null;

  const statusInfo = getHardwareConnectionStatus(device, liveSensors);
  const isLive = winch.streaming || statusInfo.state === 'connected';
  const driveMeta = stateLabelRu(winch.driveState);
  const effectiveLimitKg = Math.min(winch.maxKg, winch.hardwareCutoutKg);
  const tensionPct = Math.min(100, Math.round((winch.tensionKg / Math.max(10, effectiveLimitKg)) * 100));

  const startMode = async (mode: 'virtual_test' | 'web_serial' | 'websocket_bridge') => {
    setBusy(true);
    setNotice('');
    try {
      const res = await connectRealHardwareDevice({
        device,
        transportOverride: mode,
        onDeviceUpdated,
        onDisconnectedNotice: (reason) => setNotice(reason),
      });
      setNotice(res.message);
    } finally {
      setBusy(false);
    }
  };

  const stopController = async () => {
    setBusy(true);
    try {
      await disconnectRealHardwareDevice({ device, onDeviceUpdated });
      setNotice('Контроллер лебёдки отключён.');
    } finally {
      setBusy(false);
    }
  };

  const sendMove = async (action: WinchMoveAction) => {
    if (!isLive) {
      setNotice('Сначала запустите виртуальный тест или подключите проводной контроллер.');
      return;
    }
    await sendEsp32WinchCommand({
      cmd: 'WINCH_MOVE',
      action,
      targetKg: winch.targetKg,
      maxKg: winch.maxKg,
      speedPct: winch.speedPct,
    });
  };

  const pushConfig = async (patch: {
    targetKg?: number;
    maxKg?: number;
    speedPct?: number;
    autoLock?: boolean;
    autoHold?: boolean;
  }) => {
    await sendEsp32WinchCommand({
      cmd: 'WINCH_CONFIG',
      voltage: 220,
      targetKg: patch.targetKg ?? winch.targetKg,
      maxKg: patch.maxKg ?? winch.maxKg,
      autoLock: patch.autoLock ?? winch.autoLock,
      autoHold: patch.autoHold ?? winch.autoHold,
      speedPct: patch.speedPct ?? winch.speedPct,
    });
  };

  return (
    <div className="rounded-xl st-surface border st-border overflow-hidden">
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 border-b st-border">
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-2.5 text-left cursor-pointer group"
        >
          {expanded ? (
            <ChevronUp className="w-4 h-4 st-muted group-hover:opacity-100" />
          ) : (
            <ChevronDown className="w-4 h-4 st-muted group-hover:opacity-100" />
          )}
          <Zap className="w-4 h-4 text-amber-500 shrink-0" />
          <div>
            <div className="font-display text-sm font-semibold">
              Пульт тестирования и отладки контроллера лебёдки (220 В · виртуальный / проводной)
            </div>
            <div className="text-[11px] st-muted font-mono">
              {isLive
                ? `${winch.virtualMode ? 'Виртуальный стенд' : 'Проводной канал'} · ${driveMeta.text} · ${winch.tensionKg.toFixed(1)} кг · ${winch.motorHz.toFixed(1)} Гц`
                : 'Ожидает запуска виртуального теста или подключения по USB-C / RS-485'}
            </div>
          </div>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {!isLive ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void startMode('virtual_test')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg st-accent-bg text-xs font-medium cursor-pointer disabled:opacity-60"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Запустить виртуальный тест</span>
              </button>
              <button
                type="button"
                disabled={busy || !caps.webSerial}
                title={
                  caps.webSerial
                    ? 'Подключить будущий проводной контроллер (COM / USB-C / RS-485)'
                    : 'Web Serial доступен в Chrome / Edge'
                }
                onClick={() => void startMode('web_serial')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border st-border text-xs font-medium hover:opacity-85 cursor-pointer disabled:opacity-45"
              >
                <Usb className="w-3.5 h-3.5" />
                <span>Проводной USB Serial</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={resetVirtualWinchTest}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border st-border text-xs font-medium hover:opacity-85 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Сброс в 0 кг</span>
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void stopController()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-medium hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
              >
                <Unplug className="w-3.5 h-3.5" />
                <span>Остановить</span>
              </button>
            </>
          )}
        </div>
      </div>

      {expanded && (
        <div className="p-4 space-y-4">
          {notice && (
            <div className="px-3 py-2 rounded-lg st-surface-muted border st-border text-xs">
              {notice}
            </div>
          )}

          {/* Live Telemetry Readout Row */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <div className="p-3 rounded-lg st-surface-muted border st-border">
              <div className="text-[11px] st-muted">Текущая тяга</div>
              <div className="font-mono text-xl font-bold tabular-nums mt-0.5">
                {winch.tensionKg.toFixed(1)} <span className="text-xs font-normal st-muted">кг</span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-150 ${
                    winch.driveState === 'ESTOP'
                      ? 'bg-rose-600'
                      : winch.tensionKg >= effectiveLimitKg
                      ? 'bg-amber-500'
                      : 'bg-cyan-600'
                  }`}
                  style={{ width: `${tensionPct}%` }}
                />
              </div>
            </div>

            <div className="p-3 rounded-lg st-surface-muted border st-border">
              <div className="text-[11px] st-muted">Отсечка / Цель</div>
              <div className="font-mono text-base font-semibold tabular-nums mt-1">
                {effectiveLimitKg} / {winch.targetKg} <span className="text-xs font-normal st-muted">кг</span>
              </div>
              <div className="text-[10px] font-mono st-muted mt-1">
                Аппар. предел: {winch.hardwareCutoutKg} кг
              </div>
            </div>

            <div className="p-3 rounded-lg st-surface-muted border st-border">
              <div className="text-[11px] st-muted">Частотник 220 В</div>
              <div className="font-mono text-base font-semibold tabular-nums mt-1">
                {winch.motorHz.toFixed(1)} Гц <span className="text-xs font-normal st-muted">· {winch.speedPct}%</span>
              </div>
              <div className="text-[10px] font-mono st-muted mt-1">Питание: 220 В AC</div>
            </div>

            <div className="p-3 rounded-lg st-surface-muted border st-border">
              <div className="text-[11px] st-muted">Ход троса</div>
              <div className="font-mono text-base font-semibold tabular-nums mt-1">
                {winch.ropeTravelCm.toFixed(1)} <span className="text-xs font-normal st-muted">см</span>
              </div>
              <div className="text-[10px] font-mono st-muted mt-1">
                {winch.virtualMode ? 'Режим: Виртуальный' : 'Режим: Проводной'}
              </div>
            </div>

            <div className="p-3 rounded-lg st-surface-muted border st-border col-span-2 sm:col-span-1">
              <div className="text-[11px] st-muted">Статус привода</div>
              <div className={`font-mono text-xs font-bold mt-1 leading-snug ${driveMeta.accentClass}`}>
                {driveMeta.text}
              </div>
              <div className="text-[10px] font-mono st-muted mt-1">
                {winch.lastPacketAt ? `Пакет: ${winch.lastPacketAt.slice(11, 19)}` : 'Нет потока'}
              </div>
            </div>
          </div>

          {/* Controls + Thresholds Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: Setpoints & Safety */}
            <div className="lg:col-span-5 p-3.5 rounded-lg st-surface-muted border st-border space-y-3 text-xs">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium">Целевая тяга (автокоррекция)</span>
                  <span className="font-mono font-semibold tabular-nums">{winch.targetKg} кг</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={250}
                  step={5}
                  value={winch.targetKg}
                  onChange={(e) => void pushConfig({ targetKg: Number(e.target.value) })}
                  className="w-full cursor-pointer accent-cyan-600"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium">Отсечка автоблока (Макс. кг)</span>
                  <span className="font-mono font-semibold tabular-nums">{winch.maxKg} кг</span>
                </div>
                <input
                  type="range"
                  min={20}
                  max={300}
                  step={5}
                  value={winch.maxKg}
                  onChange={(e) => void pushConfig({ maxKg: Number(e.target.value) })}
                  className="w-full cursor-pointer accent-amber-600"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="font-medium">Скорость ПЧ 220 В</span>
                  <span className="font-mono font-semibold tabular-nums">{winch.speedPct}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={winch.speedPct}
                  onChange={(e) => void pushConfig({ speedPct: Number(e.target.value) })}
                  className="w-full cursor-pointer accent-cyan-600"
                />
              </div>

              <div className="pt-1 border-t st-border space-y-1.5">
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Автоблок при достижении отсечки ({effectiveLimitKg} кг)</span>
                  <input
                    type="checkbox"
                    checked={winch.autoLock}
                    onChange={(e) => void pushConfig({ autoLock: e.target.checked })}
                    className="rounded accent-cyan-600"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Автокоррекция веса ({winch.targetKg} ±1.5 кг)</span>
                  <input
                    type="checkbox"
                    disabled={winch.driveState === 'ESTOP'}
                    checked={winch.autoHold}
                    onChange={(e) => {
                      const next = e.target.checked;
                      void pushConfig({ autoHold: next });
                      if (isLive) {
                        void sendMove(next ? 'HOLD' : 'STOP');
                      }
                    }}
                    className="rounded accent-emerald-600"
                  />
                </label>
                <label className="flex items-center justify-between gap-2 cursor-pointer">
                  <span>Передавать тестовую тягу в тренировочную сессию</span>
                  <input
                    type="checkbox"
                    checked={winch.feedSessionTelemetry}
                    onChange={(e) => setVirtualWinchFeedSessionTelemetry(e.target.checked)}
                    className="rounded accent-cyan-600"
                  />
                </label>
              </div>
            </div>

            {/* Center: Drive Command Buttons */}
            <div className="lg:col-span-3 p-3.5 rounded-lg st-surface-muted border st-border flex flex-col justify-between gap-3">
              <div className="text-xs font-medium">Ручное управление (удержание)</div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  disabled={!isLive || winch.driveState === 'ESTOP'}
                  onPointerDown={(e) => {
                    if (e.button !== 0 && e.pointerType === 'mouse') return;
                    void sendMove('UP');
                  }}
                  onPointerUp={() => {
                    if (winch.driveState === 'UP') void sendMove('STOP');
                  }}
                  onPointerLeave={() => {
                    if (winch.driveState === 'UP') void sendMove('STOP');
                  }}
                  onPointerCancel={() => {
                    if (winch.driveState === 'UP') void sendMove('STOP');
                  }}
                  className={`flex flex-col items-center justify-center gap-1 py-3 px-2 rounded-lg text-xs font-semibold cursor-pointer select-none disabled:opacity-45 ${
                    winch.driveState === 'UP'
                      ? 'bg-cyan-600 text-white'
                      : 'border border-cyan-500/60 st-surface hover:opacity-90'
                  }`}
                >
                  <ArrowUp className="w-4 h-4" />
                  <span>Вверх</span>
                </button>

                <button
                  type="button"
                  disabled={!isLive}
                  onClick={() => void sendMove('STOP')}
                  className="flex flex-col items-center justify-center gap-1 py-3 px-2 rounded-lg border st-border st-surface text-xs font-semibold hover:opacity-90 cursor-pointer disabled:opacity-45"
                >
                  <Square className="w-4 h-4 fill-current" />
                  <span>Стоп</span>
                </button>

                <button
                  type="button"
                  disabled={!isLive || winch.driveState === 'ESTOP'}
                  onPointerDown={(e) => {
                    if (e.button !== 0 && e.pointerType === 'mouse') return;
                    void sendMove('DOWN');
                  }}
                  onPointerUp={() => {
                    if (winch.driveState === 'DOWN') void sendMove('STOP');
                  }}
                  onPointerLeave={() => {
                    if (winch.driveState === 'DOWN') void sendMove('STOP');
                  }}
                  onPointerCancel={() => {
                    if (winch.driveState === 'DOWN') void sendMove('STOP');
                  }}
                  className={`flex flex-col items-center justify-center gap-1 py-3 px-2 rounded-lg text-xs font-semibold cursor-pointer select-none disabled:opacity-45 ${
                    winch.driveState === 'DOWN'
                      ? 'bg-sky-600 text-white'
                      : 'border st-border st-surface hover:opacity-90'
                  }`}
                >
                  <ArrowDown className="w-4 h-4" />
                  <span>Вниз</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!isLive || winch.driveState === 'ESTOP'}
                  onClick={() =>
                    void sendMove(winch.driveState === 'FAST_DOWN' ? 'STOP' : 'FAST_DOWN')
                  }
                  className={`inline-flex items-center justify-center gap-1 py-2 px-2 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-45 ${
                    winch.driveState === 'FAST_DOWN'
                      ? 'bg-orange-600 text-white'
                      : 'border border-orange-500/70 bg-orange-50 dark:bg-orange-950/30 text-orange-800 dark:text-orange-200'
                  }`}
                >
                  <ChevronsDown className="w-4 h-4 shrink-0" />
                  <span>{winch.driveState === 'FAST_DOWN' ? 'Стоп спуск' : 'Быстр. спуск'}</span>
                </button>

                {winch.driveState === 'ESTOP' ? (
                  <button
                    type="button"
                    disabled={!isLive}
                    onClick={() => void sendMove('RESET_ESTOP')}
                    className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-500 cursor-pointer disabled:opacity-45"
                  >
                    <RotateCcw className="w-4 h-4 shrink-0" />
                    <span>Сброс E-STOP</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!isLive}
                    onClick={() => void sendMove('ESTOP')}
                    className="inline-flex items-center justify-center gap-1 py-2 px-2 rounded-lg bg-red-600 text-white text-xs font-bold hover:bg-red-500 cursor-pointer disabled:opacity-45"
                  >
                    <ShieldAlert className="w-4 h-4 shrink-0" />
                    <span>СТОП 220В</span>
                  </button>
                )}
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={() => void startMode('websocket_bridge')}
                className="inline-flex items-center justify-center gap-1.5 py-1.5 px-2.5 rounded-lg border st-border text-[11px] st-muted hover:opacity-90 cursor-pointer"
              >
                <Wifi className="w-3.5 h-3.5" />
                <span>Локальный проводной шлюз (LAN WS)</span>
              </button>
            </div>

            {/* Right: Live JSON Command Protocol Log */}
            <div className="lg:col-span-4 p-3.5 rounded-lg bg-slate-950 text-slate-100 border border-slate-800 flex flex-col justify-between gap-2 min-h-[210px]">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-mono font-semibold text-cyan-300">
                  Протокол контроллера (TX / SIM / RX · UART JSON)
                </span>
                {winch.commandLog.length > 0 && (
                  <button
                    type="button"
                    onClick={clearWinchCommandLog}
                    className="inline-flex items-center gap-1 text-slate-400 hover:text-slate-200 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Очистить</span>
                  </button>
                )}
              </div>

              <div className="flex-1 max-h-[170px] overflow-y-auto font-mono text-[10px] space-y-1 pr-1">
                {winch.commandLog.length === 0 ? (
                  <div className="text-slate-500 py-6 text-center">
                    Запустите контроллер и нажмите «Вверх», «Вниз» или «СТОП 220В» — здесь отобразятся реальные JSON-фреймы протокола.
                  </div>
                ) : (
                  winch.commandLog.map((entry) => (
                    <div key={entry.id} className="leading-snug break-all">
                      <span className="text-slate-500">{entry.ts}</span>{' '}
                      <span
                        className={
                          entry.dir === 'TX'
                            ? 'text-amber-400 font-semibold'
                            : entry.dir === 'RX'
                            ? 'text-emerald-400 font-semibold'
                            : 'text-cyan-400 font-semibold'
                        }
                      >
                        [{entry.dir}]
                      </span>{' '}
                      <span className="text-slate-200">{entry.payload}</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
