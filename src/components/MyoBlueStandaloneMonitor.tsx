import React, { useEffect, useState } from 'react';
import type { EquipmentDevice } from '../types';
import { apiRequest, getAuthToken } from '../utils/api';
import { MyoBlueControlPanel } from './MyoBlueControlPanel';

export const MyoBlueStandaloneMonitor: React.FC = () => {
  const [device, setDevice] = useState<EquipmentDevice | undefined>(undefined);

  useEffect(() => {
    document.title = 'MYOblue-GUI — Монитор миодатчиков';
    const savedTheme = localStorage.getItem('atlant_theme');
    if (savedTheme === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }

    if (!getAuthToken()) return;
    apiRequest<{ equipment?: EquipmentDevice[] }>('/api/state')
      .then((res) => {
        const myo = res?.equipment?.find((d) => d.type === 'myoblue_emg');
        if (myo) setDevice(myo);
      })
      .catch(() => {
        // Standalone mirror window works over BroadcastChannel even without API fetch
      });
  }, []);

  return (
    <MyoBlueControlPanel
      device={device}
      onDeviceUpdated={setDevice}
      standaloneMode
      defaultExpanded
    />
  );
};
