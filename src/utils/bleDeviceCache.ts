import type {
  EquipmentType,
  HardwareTransportMode,
  NativeBluetoothProtocol,
  ScaleCalibrationConfig,
} from '../types';

export interface CachedBleDeviceState {
  type: EquipmentType;
  equipmentId: string;
  deviceName: string;
  transport: Exclude<HardwareTransportMode, 'disconnected'>;
  webBleDeviceId?: string;
  nativeDeviceId?: string;
  nativeAddress?: string;
  nativeAddressType?: 'public' | 'random' | 'unspecified';
  nativePort?: string;
  nativeProtocol?: NativeBluetoothProtocol;
  deviceNameFilter?: string;
  bridgeUrl?: string;
  serialBaudRate?: number;
  batteryPct?: number;
  discoveredServices?: string[];
  lastReadingText?: string;
  lastConnectedAt: string;
  readyOnStartup: boolean;
  calibration?: ScaleCalibrationConfig;
}

const DB_NAME = 'pravilo_ble_cache';
const DB_VERSION = 1;
const STORE_NAME = 'devices';

function openBleCacheDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof window.indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'type' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function saveBleDeviceCache(entry: CachedBleDeviceState): Promise<void> {
  const db = await openBleCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(entry);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function updateBleDeviceCacheMetadata(
  type: EquipmentType,
  patch: Partial<Pick<CachedBleDeviceState, 'lastReadingText' | 'batteryPct' | 'calibration' | 'readyOnStartup'>>
): Promise<void> {
  const existing = await getBleDeviceCache(type);
  if (!existing) return;
  await saveBleDeviceCache({ ...existing, ...patch });
}

export async function getBleDeviceCache(type: EquipmentType): Promise<CachedBleDeviceState | null> {
  const db = await openBleCacheDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(type);
      req.onsuccess = () => {
        db.close();
        resolve((req.result as CachedBleDeviceState | undefined) || null);
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function getAllBleDeviceCaches(): Promise<CachedBleDeviceState[]> {
  const db = await openBleCacheDb();
  if (!db) return [];
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        db.close();
        const rows = Array.isArray(req.result) ? (req.result as CachedBleDeviceState[]) : [];
        resolve(rows);
      };
      req.onerror = () => {
        db.close();
        resolve([]);
      };
    } catch {
      db.close();
      resolve([]);
    }
  });
}

export async function removeBleDeviceCache(type: EquipmentType): Promise<void> {
  const db = await openBleCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(type);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export async function clearAllBleDeviceCaches(): Promise<void> {
  const db = await openBleCacheDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}
