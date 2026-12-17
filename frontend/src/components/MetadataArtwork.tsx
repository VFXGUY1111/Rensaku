import { Tv } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api";
import {
  TVMAZE_ARTWORK_STALL_MS,
  createArtworkLifecycleState,
  nextArtworkRetryDelay,
  shouldTriggerArtworkStallFallback,
  transitionArtworkState,
} from "../utils/showDetails.js";

type MetadataArtworkProps = {
  src?: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  fallbackVariant?: "poster" | "episode";
};

export function MetadataArtwork({
  src,
  fallbackSrc,
  alt,
  className = "",
  fallbackVariant = "poster",
}: MetadataArtworkProps) {
  const [state, setState] = useState(() =>
    createArtworkLifecycleState(src, fallbackSrc),
  );
  const stateRef = useRef(state);
  const mountedRef = useRef(true);
  const retryTimerRef = useRef<number | null>(null);
  const stallTimerRef = useRef<number | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  const clearRetryTimer = () => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

  const clearStallTimer = () => {
    if (stallTimerRef.current !== null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  };

  const applyEvent = (event: Parameters<typeof transitionArtworkState>[1]) => {
    const prev = stateRef.current;
    const next = transitionArtworkState(prev, event);
    if (next === prev) return prev;
    stateRef.current = next;
    setState(next);
    return next;
  };

  const launchGoFallback = (expectedGen: number, url: string) => {
    let request: Promise<string> | undefined;
    try {
      request = api.loadArtworkDataURL(url);
    } catch {
      if (mountedRef.current) {
        applyEvent({ type: "FALLBACK_FAILED", generation: expectedGen });
      }
      return;
    }
    if (!request || typeof request.then !== "function") {
      if (mountedRef.current) {
        applyEvent({ type: "FALLBACK_FAILED", generation: expectedGen });
      }
      return;
    }
    void request
      .then((dataUrl) => {
        if (!mountedRef.current) return;
        applyEvent({
          type: "FALLBACK_SUCCESS",
          generation: expectedGen,
          dataUrl,
        });
      })
      .catch(() => {
        if (!mountedRef.current) return;
        applyEvent({ type: "FALLBACK_FAILED", generation: expectedGen });
      });
  };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      clearRetryTimer();
      clearStallTimer();
    };
  }, []);

  useLayoutEffect(() => {
    const prev = stateRef.current;
    const next = transitionArtworkState(prev, {
      type: "SOURCE_CHANGED",
      src,
      fallbackSrc,
    });
    if (next === prev) return;
    clearRetryTimer();
    clearStallTimer();
    stateRef.current = next;
    setState(next);
  }, [src, fallbackSrc]);

  useLayoutEffect(() => {
    const img = imgRef.current;
    const cur = stateRef.current;
    if (
      img &&
      img.complete &&
      img.naturalWidth > 0 &&
      cur.generation === state.generation &&
      img.getAttribute("src") === cur.candidate &&
      !cur.loaded &&
      !cur.failed &&
      !cur.retrying
    ) {
      clearRetryTimer();
      clearStallTimer();
      applyEvent({
        type: "DIRECT_LOAD",
        generation: cur.generation,
        syncCacheHit: true,
      });
    }
  }, [
    state.candidate,
    state.retryAttempt,
    state.retrying,
    state.generation,
    state.loaded,
    state.failed,
  ]);

  useEffect(() => {
    clearStallTimer();
    if (
      state.retrying ||
      !shouldTriggerArtworkStallFallback({
        url: state.candidate,
        loaded: state.loaded,
        failed: state.failed,
        fallbackRequested: state.fallbackAttempted,
      })
    ) {
      return;
    }
    const expectedGen = state.generation;
    const activeUrl = state.candidate;
    stallTimerRef.current = window.setTimeout(() => {
      stallTimerRef.current = null;
      if (!mountedRef.current) return;
      const prev = stateRef.current;
      const next = applyEvent({
        type: "STALL_TIMEOUT",
        generation: expectedGen,
      });
      if (next.fallbackInFlight && !prev.fallbackInFlight) {
        launchGoFallback(expectedGen, activeUrl);
      }
    }, TVMAZE_ARTWORK_STALL_MS);
    return () => clearStallTimer();
  }, [
    state.candidate,
    state.retrying,
    state.loaded,
    state.failed,
    state.fallbackAttempted,
    state.generation,
  ]);

  const handleDirectError = (expectedGen: number) => {
    if (!mountedRef.current) return;
    clearStallTimer();
    const prev = stateRef.current;
    const next = applyEvent({ type: "DIRECT_ERROR", generation: expectedGen });
    if (next === prev) return;

    if (next.fallbackInFlight && !prev.fallbackInFlight) {
      launchGoFallback(expectedGen, prev.candidate);
      return;
    }
    if (next.retrying && !next.fallbackInFlight) {
      const delay = nextArtworkRetryDelay(prev.candidate, prev.retryAttempt);
      if (delay !== null) {
        clearRetryTimer();
        retryTimerRef.current = window.setTimeout(() => {
          retryTimerRef.current = null;
          if (!mountedRef.current) return;
          applyEvent({ type: "RETRY_TIMER_FIRED", generation: expectedGen });
        }, delay);
      }
    }
  };
  const showImage =
    Boolean(state.candidate) && !state.failed && !state.retrying;
  const showShimmer =
    Boolean(state.candidate) && !state.failed && !state.loaded;

  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-[7px] border border-[var(--border)] bg-[var(--surface-2)] text-center text-[8px] leading-[1.1] text-[var(--muted)] ${className}`}
    >
      {showShimmer ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 animate-pulse bg-[color-mix(in_srgb,var(--text)_8%,var(--surface-2))] motion-reduce:animate-none"
        />
      ) : null}
      {showImage ? (
        <img
          ref={imgRef}
          key={`${state.candidate}::${state.retryAttempt}::${state.generation}`}
          className={`relative z-[1] block h-full w-full object-cover object-center ${state.cachedInstant ? "" : "transition-opacity duration-150 "}${state.loaded ? "opacity-100" : "opacity-0"}`}
          src={state.candidate}
          alt={alt}
          referrerPolicy="no-referrer"
          decoding="async"
          onLoad={() => {
            clearRetryTimer();
            clearStallTimer();
            applyEvent({ type: "DIRECT_LOAD", generation: state.generation });
          }}
          onError={() => handleDirectError(state.generation)}
        />
      ) : !state.candidate || state.failed ? (
        fallbackVariant === "episode" ? (
          <Tv className="h-5 w-5 text-[var(--muted)]" aria-hidden="true" />
        ) : (
          <span aria-hidden="true">No poster</span>
        )
      ) : null}
    </span>
  );
}
