import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Tier 1 Google Maps Platform quota & auth failure guard registered before React mounts
let lastGmpAuthReason: string | null = null;

(window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
  window.dispatchEvent(
    new CustomEvent('gmp-auth-failure', {
      detail: { reason: lastGmpAuthReason || 'AuthenticationFailed' },
    })
  );
};

const origConsoleError = console.error;
console.error = (...args: unknown[]) => {
  origConsoleError.apply(console, args);
  const msg = args.map((a) => String(a)).join(' ');
  const isMapsMessage = /google\s*maps|maps\s*javascript\s*api|\bgmp\b/i.test(msg);

  if (
    msg.includes('OverQuotaMapError') ||
    (isMapsMessage && msg.includes('QuotaExceededError'))
  ) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
    return;
  }

  const authMatch = msg.match(
    /(RefererNotAllowedMapError|InvalidKeyMapError|BillingNotEnabledMapError|ApiNotActivatedMapError|ExpiredKeyMapError)/
  );
  if (authMatch) {
    lastGmpAuthReason = authMatch[1];
    window.dispatchEvent(
      new CustomEvent('gmp-auth-failure', {
        detail: { reason: authMatch[1] },
      })
    );
  }
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
