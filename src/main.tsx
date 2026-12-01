import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { MyoBlueStandaloneMonitor } from './components/MyoBlueStandaloneMonitor.tsx';
import './index.css';
import {
  applyAndroidAppManifestToDocument,
  getActiveAndroidAppFlavor,
} from './utils/androidApps';

applyAndroidAppManifestToDocument(getActiveAndroidAppFlavor());
registerSW({ immediate: true });

const windowTarget =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('window')
    : null;

createRoot(document.getElementById('root')!).render(
  windowTarget === 'myoblue' ? <MyoBlueStandaloneMonitor /> : <App />
);

