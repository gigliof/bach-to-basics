/**
 * Before a photo or screenshot is read as sheet music, the user picks the
 * part that holds the piece. Drag inside the selection to move it, drag its
 * corners or edges to resize it, or drag elsewhere to draw a new one. Works
 * with a finger, the Apple Pencil or the mouse.
 *
 * Images the browser can't show (TIFF in Chrome, HEIC outside Safari) skip
 * the dialog and are sent as they are.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useAppStore } from "../../store/useAppStore";
import {
  cropFromDrag,
  cropToFile,
  isWholeImage,
  moveCrop,
  resizeCrop,
  WHOLE_IMAGE,
  type CropHandle,
  type CropRect,
} from "../../utils/scanCrop";

const HANDLES: CropHandle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

type Drag =
  | { kind: "move" | "draw"; startX: number; startY: number; start: CropRect }
  | { kind: "resize"; handle: CropHandle; startX: number; startY: number; start: CropRect };

export function ScanCropDialog() {
  const file = useAppStore((s) => s.pendingScan);
  const finish = useAppStore((s) => s.finishScanCrop);
  const [image, setImage] = useState<{ file: File; bitmap: ImageBitmap } | null>(null);

  // Decode the picked image; if the browser can't, send it unchanged
  useEffect(() => {
    if (!file) return;
    let cancelled = false;
    createImageBitmap(file)
      .then((bitmap) => {
        if (cancelled) bitmap.close();
        else setImage({ file, bitmap });
      })
      .catch(() => {
        if (!cancelled) finish(file);
      });
    return () => {
      cancelled = true;
    };
  }, [file, finish]);

  // Free the decoded image once it is no longer shown
  useEffect(() => () => image?.bitmap.close(), [image]);

  if (!file || !image || image.file !== file) return null;
  return <CropView key={file.name + file.size} file={file} bitmap={image.bitmap} finish={finish} />;
}

function CropView({
  file,
  bitmap,
  finish,
}: {
  file: File;
  bitmap: ImageBitmap;
  finish: (f: File | null) => void;
}) {
  const [rect, setRect] = useState<CropRect>(WHOLE_IMAGE);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  // Fit the picture in the dialog
  const maxW = Math.min(window.innerWidth - 64, 960);
  const maxH = Math.min(window.innerHeight - 220, 760);
  const scale = Math.min(maxW / bitmap.width, maxH / bitmap.height, 1);
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  useLayoutEffect(() => {
    const c = canvasRef.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bitmap, 0, 0, c.width, c.height);
  }, [bitmap, w, h]);

  const confirm = async () => {
    if (busy) return;
    if (isWholeImage(rect)) return finish(file);
    setBusy(true);
    try {
      finish(await cropToFile(bitmap, rect, file));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") finish(null);
      else if (e.key === "Enter") void confirm();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const toFraction = (e: React.PointerEvent) => {
    const r = areaRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button > 0) return;
    const p = toFraction(e);
    const handle = (e.target as HTMLElement).dataset.handle as CropHandle | undefined;
    const inside =
      p.x >= rect.x && p.x <= rect.x + rect.w && p.y >= rect.y && p.y <= rect.y + rect.h;
    drag.current = handle
      ? { kind: "resize", handle, startX: p.x, startY: p.y, start: rect }
      : {
          kind: inside && !isWholeImage(rect) ? "move" : "draw",
          startX: p.x,
          startY: p.y,
          start: rect,
        };
    areaRef.current?.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = toFraction(e);
    const dx = p.x - d.startX;
    const dy = p.y - d.startY;
    if (d.kind === "move") setRect(moveCrop(d.start, dx, dy));
    else if (d.kind === "resize") setRect(resizeCrop(d.start, d.handle, dx, dy));
    else {
      const drawn = cropFromDrag(d.startX, d.startY, p.x, p.y);
      if (drawn) setRect(drawn);
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    drag.current = null;
    areaRef.current?.releasePointerCapture?.(e.pointerId);
  };

  const pct = (v: number) => `${v * 100}%`;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 2600,
        background: "rgba(0,0,0,0.55)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-crop-title"
        data-testid="scan-crop"
        style={{
          background: "var(--color-surface)",
          color: "var(--color-text)",
          border: "1px solid var(--color-border)",
          borderRadius: 12,
          boxShadow: "0 16px 48px rgba(0,0,0,0.45)",
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 12,
          fontSize: 13,
          lineHeight: 1.5,
          maxWidth: "100%",
        }}
      >
        <div>
          <h2 id="scan-crop-title" style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>
            Select the music to read
          </h2>
          <p style={{ margin: "2px 0 0", color: "var(--color-text-muted)", fontSize: 12 }}>
            Drag over the piece you want. Leaving out other exercises, titles and text reads better.
          </p>
        </div>

        <div
          ref={areaRef}
          data-testid="scan-crop-area"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          style={{
            position: "relative",
            width: w,
            height: h,
            alignSelf: "center",
            overflow: "hidden",
            borderRadius: 4,
            touchAction: "none",
            cursor: "crosshair",
            userSelect: "none",
          }}
        >
          <canvas ref={canvasRef} style={{ width: w, height: h, display: "block" }} />
          <div
            data-testid="scan-crop-rect"
            style={{
              position: "absolute",
              left: pct(rect.x),
              top: pct(rect.y),
              width: pct(rect.w),
              height: pct(rect.h),
              outline: "2px solid var(--color-accent)",
              boxShadow: isWholeImage(rect) ? "none" : "0 0 0 9999px rgba(0,0,0,0.45)",
              cursor: isWholeImage(rect) ? "crosshair" : "move",
            }}
          >
            {HANDLES.map((hd) => (
              <span
                key={hd}
                data-handle={hd}
                style={{
                  position: "absolute",
                  width: 22,
                  height: 22,
                  marginLeft: -11,
                  marginTop: -11,
                  left: hd.includes("w") ? "0%" : hd.includes("e") ? "100%" : "50%",
                  top: hd.includes("n") ? "0%" : hd.includes("s") ? "100%" : "50%",
                  borderRadius: 11,
                  background: "var(--color-accent)",
                  border: "3px solid #fff",
                  boxShadow: "0 1px 4px rgba(0,0,0,0.4)",
                  cursor: `${hd}-resize`,
                  touchAction: "none",
                }}
              />
            ))}
          </div>
        </div>

        {error && <div style={{ color: "var(--color-danger-text)", fontSize: 12 }}>{error}</div>}

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" }}>
          <CropButton onClick={() => finish(null)}>Cancel</CropButton>
          <CropButton onClick={() => finish(file)}>Use whole image</CropButton>
          <CropButton primary onClick={() => void confirm()} disabled={busy}>
            {busy ? "Cropping…" : "Read selection"}
          </CropButton>
        </div>
      </div>
    </div>
  );
}

function CropButton({
  primary,
  disabled,
  onClick,
  children,
}: {
  primary?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        height: 34,
        padding: "0 14px",
        borderRadius: 7,
        fontSize: 13,
        fontWeight: 600,
        fontFamily: "inherit",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.6 : 1,
        border: primary ? "none" : "1px solid var(--color-border)",
        background: primary ? "var(--color-accent)" : "var(--color-surface-2)",
        color: primary ? "var(--color-on-accent)" : "var(--color-text)",
      }}
    >
      {children}
    </button>
  );
}
