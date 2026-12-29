import { useState, useEffect, useRef } from 'react';

/**
 * Ensures a loading spinner stays visible for at least `minDurationMs` once triggered,
 * giving the user smooth visual feedback on fast local APIs without penalizing slow networks.
 */
export function useMinLoadingTime(isLoading: boolean, minDurationMs = 380): boolean {
  const [visible, setVisible] = useState<boolean>(isLoading);
  const startTimeRef = useRef<number | null>(isLoading ? Date.now() : null);

  useEffect(() => {
    if (isLoading) {
      startTimeRef.current = Date.now();
      setVisible(true);
      return;
    }

    const startedAt = startTimeRef.current;
    if (startedAt === null) {
      setVisible(false);
      return;
    }

    const elapsed = Date.now() - startedAt;
    const remaining = Math.max(0, minDurationMs - elapsed);

    if (remaining === 0) {
      setVisible(false);
      startTimeRef.current = null;
      return;
    }

    const timer = setTimeout(() => {
      setVisible(false);
      startTimeRef.current = null;
    }, remaining);

    return () => clearTimeout(timer);
  }, [isLoading, minDurationMs]);

  return visible;
}

