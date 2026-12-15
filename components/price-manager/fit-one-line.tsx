"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { nextFontSize } from "@/lib/price-manager/print-layout";

interface FitOneLineProps {
  text: string;
  /** Design font size of the cell; only this small range is allowed. */
  maxFontSize?: number;
  minFontSize?: number;
  className?: string;
}

/**
 * One line of text that never wraps: the box is never truncated or widened, the
 * font shrinks in 0.25 px steps (down to `minFontSize`) until the text fits with a
 * 4 % margin. Preview, print copy and the hidden measuring copy all use this, so
 * their widths and line counts are identical.
 */
export function FitOneLine({
  text,
  maxFontSize = 12,
  minFontSize = 9,
  className = "",
}: FitOneLineProps) {
  const boxRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [size, setSize] = useState(maxFontSize);

  const fit = useCallback(() => {
    const box = boxRef.current;
    const line = textRef.current;
    if (!box || !line) return;
    const available = box.clientWidth;
    if (available <= 0) return;
    let next = maxFontSize;
    box.style.fontSize = `${next}px`;
    // The inner span is only as wide as its text; the box is the pill's inner width.
    for (let guard = 0; guard < 64; guard += 1) {
      const smaller = nextFontSize(line.getBoundingClientRect().width, available, next, minFontSize);
      if (smaller === null) break;
      next = smaller;
      box.style.fontSize = `${next}px`;
    }
    setSize(next);
  }, [maxFontSize, minFontSize]);

  useLayoutEffect(() => {
    fit();
  }, [fit, text]);

  // The font decides the width: measure once more when it has loaded.
  useLayoutEffect(() => {
    const fonts = document.fonts;
    if (!fonts?.ready) return;
    let alive = true;
    void fonts.ready.then(() => {
      if (alive) fit();
    });
    return () => {
      alive = false;
    };
  }, [fit]);

  return (
    <span
      ref={boxRef}
      data-quote-fit
      dir="rtl"
      style={{ fontSize: size }}
      className={`block w-full overflow-hidden leading-[14px] whitespace-nowrap ${className}`}
    >
      <span ref={textRef} data-quote-fit-text className="inline-block whitespace-nowrap align-middle">
        {text}
      </span>
    </span>
  );
}
