"use client";

import { useCallback, useEffect, useRef } from "react";

// Each resource gets its own latest-request-wins scope. Cleanup invalidates
// completions even when a fetch implementation ignores cancellation.
export function useRequestScope() {
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => {
    current.current?.abort();
    current.current = null;
  }, []);
  return useCallback(() => {
    current.current?.abort();
    const controller = new AbortController();
    current.current = controller;
    return {
      signal: controller.signal,
      isCurrent: () => current.current === controller && !controller.signal.aborted,
    };
  }, []);
}
