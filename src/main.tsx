import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { MyoBlueStandaloneMonitor } from './components/MyoBlueStandaloneMonitor.tsx';
import './index.css';
import {
  applyAndroidAppManifestToDocument,
  getActiveAndroidAppFlavor,
} from './utils/androidApps';
import {
  applyBackgroundSettingsToDom,
  applyBlockAppearanceToDom,
  applyStyleThemeToDom,
  BG_AUTO_THEME_STORAGE_KEY,
  getInitialBackgroundSettings,
  getInitialBlockAppearance,
  getInitialStyleTheme,
  getStyleDefaultBackground,
} from './utils/themes';

const initialStyleTheme = getInitialStyleTheme();
const initialColorMode =
  typeof window !== 'undefined' && localStorage.getItem('atlant_theme') === 'dark'
    ? 'dark'
    : 'light';
applyStyleThemeToDom(initialStyleTheme, initialColorMode);
applyBlockAppearanceToDom(getInitialBlockAppearance(initialStyleTheme), initialStyleTheme);

const initialBg = getInitialBackgroundSettings();
let bootBgUrl = initialBg.imageUrl;
let bootBgOpacity = initialBg.opacity;
if (!bootBgUrl) {
  const defaultBg = getStyleDefaultBackground(initialStyleTheme);
  try {
    if (defaultBg && localStorage.getItem('atlant_bg_user_cleared') !== '1') {
      localStorage.setItem(BG_AUTO_THEME_STORAGE_KEY, initialStyleTheme);
      bootBgUrl = defaultBg.imageUrl;
      bootBgOpacity = defaultBg.opacity;
    }
  } catch {
    if (defaultBg) {
      bootBgUrl = defaultBg.imageUrl;
      bootBgOpacity = defaultBg.opacity;
    }
  }
}
applyBackgroundSettingsToDom(bootBgUrl, bootBgOpacity);

applyAndroidAppManifestToDocument(getActiveAndroidAppFlavor());
registerSW({ immediate: false });

const windowTarget =
  typeof window !== 'undefined'
    ? new URLSearchParams(window.location.search).get('window')
    : null;

createRoot(document.getElementById('root')!).render(
  windowTarget === 'myoblue' ? <MyoBlueStandaloneMonitor /> : <App />
);
