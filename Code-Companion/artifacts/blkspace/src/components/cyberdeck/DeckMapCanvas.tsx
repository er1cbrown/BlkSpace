import { useEffect, useRef, useState } from "react";
import {
  fitView,
  graticuleStep,
  panByPixels,
  project,
  tileUrl,
  tilesForView,
  unproject,
  zoomBy,
  type LonLat,
  type MapView,
} from "@/lib/deck-map";
import { DEFAULT_RASTER_TILES } from "@/lib/deck-basemap";
import { isCameraPoi } from "@/lib/deck-travel";
import type { Poi } from "@/lib/deck-search";
import { REPORT_FILL, reportMark, type TravelReport } from "@/lib/deck-reports";

type Props = {
  from: LonLat | null;
  to: LonLat | null;
  via?: LonLat[];
  line: LonLat[];
  roads?: LonLat[][];
  pois?: Poi[];
  reports?: TravelReport[];
  heading?: number | null;
  follow?: boolean;
  tileTemplate: string;
  onPick: (point: LonLat) => void;
};

function pointsKey(line: LonLat[], from: LonLat | null, to: LonLat | null): string {
  const pins = [from, to].filter((point): point is LonLat => point !== null);
  const drawn = line.length > 1 ? line : pins;
  return drawn.map((point) => `${point.lon.toFixed(5)},${point.lat.toFixed(5)}`).join(";");
}

function drawCar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  heading: number | null,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate((((heading ?? 0) - 90) * Math.PI) / 180);
  ctx.beginPath();
  ctx.moveTo(14, 0);
  ctx.lineTo(-10, 8);
  ctx.lineTo(-6, 0);
  ctx.lineTo(-10, -8);
  ctx.closePath();
  ctx.fillStyle = "#4ade80";
  ctx.fill();
  ctx.strokeStyle = "#052e16";
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.restore();
}

export function DeckMapCanvas({
  from,
  to,
  via = [],
  line,
  roads = [],
  pois = [],
  reports = [],
  heading = null,
  follow = false,
  tileTemplate,
  onPick,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [view, setView] = useState<MapView>({
    center: { lon: -84.3905, lat: 33.751 },
    zoom: 16,
  });
  const [generation, setGeneration] = useState(0);
  const images = useRef(new Map<string, HTMLImageElement>());
  const fitted = useRef("");
  const viewRef = useRef(view);
  const onPickRef = useRef(onPick);
  viewRef.current = view;
  onPickRef.current = onPick;

  const signature = pointsKey(line, from, to);

  useEffect(() => {
    if (follow && from) {
      setView((current) => ({
        ...current,
        center: from,
        zoom: Math.max(current.zoom, 16),
      }));
      return;
    }
    if (!signature || signature === fitted.current) return;
    const canvas = canvasRef.current;
    const width = canvas?.clientWidth || 800;
    const height = canvas?.clientHeight || 480;
    const pins = [from, to].filter((point): point is LonLat => point !== null);
    const focus = line.length > 1 ? line : pins;
    fitted.current = signature;
    setView(fitView(focus, width, height));
  }, [signature, from, to, line, follow]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const draw = () => {
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      if (width < 2 || height < 2) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "#0c1220";
      ctx.fillRect(0, 0, width, height);

      const tiles = tilesForView(view, width, height);
      for (const tile of tiles) {
        const url = tileUrl(tileTemplate || DEFAULT_RASTER_TILES, tile);
        if (!url) continue;
        const image = images.current.get(url);
        if (image?.complete && image.naturalWidth > 0) {
          ctx.drawImage(image, tile.left, tile.top, 256, 256);
          continue;
        }
        if (!image) {
          const next = new Image();
          next.onload = () => setGeneration((value) => value + 1);
          next.src = url;
          images.current.set(url, next);
        }
      }

      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = Math.max(2, view.zoom - 12);
      for (const road of roads) {
        if (road.length < 2) continue;
        ctx.beginPath();
        road.forEach((point, index) => {
          const pixel = project(point, view, width, height);
          if (index === 0) ctx.moveTo(pixel.x, pixel.y);
          else ctx.lineTo(pixel.x, pixel.y);
        });
        ctx.stroke();
      }

      const step = graticuleStep(view.zoom);
      const nw = unproject(0, 0, view, width, height);
      const se = unproject(width, height, view, width, height);
      ctx.strokeStyle = "rgba(250, 250, 249, 0.08)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let lon = Math.floor(nw.lon / step) * step; lon <= se.lon + step; lon += step) {
        const top = project({ lon, lat: nw.lat }, view, width, height);
        const bottom = project({ lon, lat: se.lat }, view, width, height);
        ctx.moveTo(top.x, top.y);
        ctx.lineTo(bottom.x, bottom.y);
      }
      for (let lat = Math.floor(se.lat / step) * step; lat <= nw.lat + step; lat += step) {
        const left = project({ lon: nw.lon, lat }, view, width, height);
        const right = project({ lon: se.lon, lat }, view, width, height);
        ctx.moveTo(left.x, left.y);
        ctx.lineTo(right.x, right.y);
      }
      ctx.stroke();

      if (line.length > 1) {
        ctx.beginPath();
        line.forEach((point, index) => {
          const pixel = project(point, view, width, height);
          if (index === 0) ctx.moveTo(pixel.x, pixel.y);
          else ctx.lineTo(pixel.x, pixel.y);
        });
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 6;
        ctx.stroke();
        ctx.strokeStyle = "#e0f2fe";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      for (const poi of pois) {
        const pixel = project(poi, view, width, height);
        ctx.beginPath();
        ctx.arc(pixel.x, pixel.y, isCameraPoi(poi) ? 5 : 4, 0, Math.PI * 2);
        ctx.fillStyle = isCameraPoi(poi)
          ? "#facc15"
          : poi.kind === "fuel"
            ? "#fb923c"
            : "#94a3b8";
        ctx.fill();
        if (view.zoom >= 14) {
          ctx.fillStyle = "#0f172a";
          ctx.font = "11px sans-serif";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(poi.name, pixel.x + 7, pixel.y);
        }
      }

      for (const report of reports) {
        const pixel = project(report.point, view, width, height);
        ctx.beginPath();
        if (report.type === "closed") {
          ctx.rect(pixel.x - 9, pixel.y - 9, 18, 18);
        } else {
          ctx.arc(pixel.x, pixel.y, 10, 0, Math.PI * 2);
        }
        ctx.fillStyle = REPORT_FILL[report.type] ?? "#e7e5e4";
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = "#fff";
        ctx.stroke();
        ctx.fillStyle = "#111827";
        ctx.font = "bold 11px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(reportMark(report.type), pixel.x, pixel.y + 0.5);
      }

      const pin = (point: LonLat | null, fill: string, radius: number) => {
        if (!point) return;
        const pixel = project(point, view, width, height);
        ctx.beginPath();
        ctx.arc(pixel.x, pixel.y, radius, 0, Math.PI * 2);
        ctx.fillStyle = fill;
        ctx.fill();
      };
      for (const point of via) pin(point, "#e7e5e4", 4);
      pin(to, "#f97316", 7);
      if (from) {
        const pixel = project(from, view, width, height);
        drawCar(ctx, pixel.x, pixel.y, heading);
      }
    };
    draw();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(draw);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [view, line, from, to, via, roads, pois, reports, heading, tileTemplate, generation]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const drag = {
      active: false,
      moved: false,
      x: 0,
      y: 0,
      origin: viewRef.current,
    };
    const down = (event: PointerEvent) => {
      drag.active = true;
      drag.moved = false;
      drag.x = event.clientX;
      drag.y = event.clientY;
      drag.origin = viewRef.current;
      canvas.setPointerCapture(event.pointerId);
    };
    const move = (event: PointerEvent) => {
      if (!drag.active) return;
      const dx = event.clientX - drag.x;
      const dy = event.clientY - drag.y;
      if (Math.hypot(dx, dy) > 4) drag.moved = true;
      if (!drag.moved) return;
      setView(
        panByPixels(
          drag.origin,
          dx,
          dy,
          canvas.clientWidth,
          canvas.clientHeight,
        ),
      );
    };
    const up = (event: PointerEvent) => {
      if (!drag.active) return;
      drag.active = false;
      if (drag.moved) return;
      const rect = canvas.getBoundingClientRect();
      onPickRef.current(
        unproject(
          event.clientX - rect.left,
          event.clientY - rect.top,
          viewRef.current,
          canvas.clientWidth,
          canvas.clientHeight,
        ),
      );
    };
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      setView((current) => zoomBy(current, event.deltaY < 0 ? 1 : -1));
    };
    canvas.addEventListener("pointerdown", down);
    canvas.addEventListener("pointermove", move);
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => {
      canvas.removeEventListener("pointerdown", down);
      canvas.removeEventListener("pointermove", move);
      canvas.removeEventListener("pointerup", up);
      canvas.removeEventListener("wheel", wheel);
    };
  }, []);

  return (
    <div className="relative h-full w-full" style={{ minHeight: 480 }}>
      <canvas
        ref={canvasRef}
        className="h-full w-full touch-none"
        aria-label="Route map"
      />
      <div className="absolute right-2 top-2 flex flex-col gap-1">
        <button
          type="button"
          className="h-8 w-8 rounded-md border bg-background text-lg leading-none"
          aria-label="Zoom in"
          onClick={() => setView((current) => zoomBy(current, 1))}
        >
          +
        </button>
        <button
          type="button"
          className="h-8 w-8 rounded-md border bg-background text-lg leading-none"
          aria-label="Zoom out"
          onClick={() => setView((current) => zoomBy(current, -1))}
        >
          −
        </button>
      </div>
    </div>
  );
}
