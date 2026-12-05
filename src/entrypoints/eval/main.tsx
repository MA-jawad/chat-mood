import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/assets/tailwind.css';
import { EvalApp } from './EvalApp';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <EvalApp />
  </StrictMode>,
);
