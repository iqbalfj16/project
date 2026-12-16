import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import '@fontsource/plus-jakarta-sans/latin-400.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import App from './App.tsx';
import './index.css';
import { isNativeCapacitor } from './lib/capacitor';
import { installGlobalErrorHandlers } from './services/errorReporting';

installGlobalErrorHandlers();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator && !isNativeCapacitor()) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(<App />);
