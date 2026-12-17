import { StrictMode } from 'react';
import { hydrateRoot, createRoot } from 'react-dom/client';
import App from './App';
import './styles/index.css';

const container = document.getElementById('root')!;
const app = (
  <StrictMode>
    <App />
  </StrictMode>
);

// Prerendered in production builds; plain client render in dev.
if (container.firstElementChild) hydrateRoot(container, app);
else createRoot(container).render(app);
