import React, { createContext, useContext, useEffect, useState } from 'react';

interface MapsRuntimeContextValue {
  apiKey: string;
  quotaExceeded: boolean;
  mapsEnabled: boolean;
}

const buildTimeMapsKey = (
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || ''
).trim();

const MapsRuntimeContext = createContext<MapsRuntimeContextValue>({
  apiKey: buildTimeMapsKey,
  quotaExceeded: false,
  mapsEnabled: Boolean(buildTimeMapsKey),
});

export function MapsRuntimeProvider({
  quotaExceeded,
  children,
}: {
  quotaExceeded: boolean;
  children: React.ReactNode;
}) {
  const [apiKey, setApiKey] = useState<string>(buildTimeMapsKey);

  useEffect(() => {
    if (buildTimeMapsKey) return;
    let cancelled = false;
    fetch('/api/config/public')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const serverKey = String(data.googleMapsApiKey || '').trim();
        if (serverKey) {
          setApiKey(serverKey);
        }
      })
      .catch(() => {
        // Ignore network errors cleanly; fallback corridor map handles unconfigured state
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const mapsEnabled = Boolean(apiKey) && !quotaExceeded;

  return (
    <MapsRuntimeContext.Provider value={{ apiKey, quotaExceeded, mapsEnabled }}>
      {children}
    </MapsRuntimeContext.Provider>
  );
}

export function useMapsRuntime(): MapsRuntimeContextValue {
  return useContext(MapsRuntimeContext);
}
