import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import { isNativeCapacitor } from './lib/capacitor';
import { installGlobalErrorHandlers } from './services/errorReporting';

installGlobalErrorHandlers();

if (typeof window !== 'undefined' && 'serviceWorker' in navigator && !isNativeCapacitor()) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById('root')!).render(<App />);
