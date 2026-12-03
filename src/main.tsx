import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initWhatsAdsPwa } from './lib/pwaManager.ts';

initWhatsAdsPwa();

createRoot(document.getElementById('root')!).render(<App />);
