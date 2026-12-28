import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

const DEFAULT_SIDEBAR_WIDTH = 408;
const MIN_SIDEBAR_WIDTH = 360;
const MAX_SIDEBAR_WIDTH = 520;
const STORAGE_KEY = "aniloom-sidebar-width";

function clampSidebarWidth(value: number) {
  const responsiveMaximum = Math.min(
    MAX_SIDEBAR_WIDTH,
    Math.floor(window.innerWidth * 0.36),
  );

  return Math.min(
    Math.max(value, MIN_SIDEBAR_WIDTH),
    Math.max(MIN_SIDEBAR_WIDTH, responsiveMaximum),
  );
}

export function useResizableSidebar() {
  const [sidebarWidth, setSidebarWidth] = useState(() => {
    const savedWidth = Number(localStorage.getItem(STORAGE_KEY));

    const initialWidth =
      Number.isFinite(savedWidth) && savedWidth > 0
        ? savedWidth
        : DEFAULT_SIDEBAR_WIDTH;

    return clampSidebarWidth(initialWidth);
  });

  const widthRef = useRef(sidebarWidth);

  useEffect(() => {
    widthRef.current = sidebarWidth;
  }, [sidebarWidth]);

  useEffect(() => {
    const keepWidthInsideWindow = () => {
      const nextWidth = clampSidebarWidth(widthRef.current);
      widthRef.current = nextWidth;
      setSidebarWidth(nextWidth);
      localStorage.setItem(STORAGE_KEY, String(nextWidth));
    };

    window.addEventListener("resize", keepWidthInsideWindow);
    return () => window.removeEventListener("resize", keepWidthInsideWindow);
  }, []);

  const startSidebarResize = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (window.innerWidth < 980) {
        return;
      }

      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);

      const startX = event.clientX;
      const startWidth = widthRef.current;

      const move = (moveEvent: PointerEvent) => {
        const nextWidth = clampSidebarWidth(
          startWidth + moveEvent.clientX - startX,
        );

        widthRef.current = nextWidth;
        setSidebarWidth(nextWidth);
      };

      const stop = () => {
        localStorage.setItem(STORAGE_KEY, String(widthRef.current));
        document.body.classList.remove("resizing-sidebar");
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", stop);
        window.removeEventListener("pointercancel", stop);
      };

      document.body.classList.add("resizing-sidebar");
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", stop);
      window.addEventListener("pointercancel", stop);
    },
    [],
  );

  const resetSidebarWidth = useCallback(() => {
    const nextWidth = clampSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
    widthRef.current = nextWidth;
    setSidebarWidth(nextWidth);
    localStorage.setItem(STORAGE_KEY, String(nextWidth));
  }, []);

  return {
    sidebarWidth,
    startSidebarResize,
    resetSidebarWidth,
  };
}
