import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Minus, Plus, X } from 'lucide-react';
import { computeAvatarCropRect, TARGET_AVATAR_DIMENSION } from '../../utils/avatarCrop';

async function cropImageFileToWebpBlob(params: {
  image: HTMLImageElement;
  viewportSize: number;
  zoom: number;
  offsetX: number;
  offsetY: number;
  outputSize?: number;
  quality?: number;
}): Promise<{ blob: Blob; previewUrl: string }> {
  const outputSize = params.outputSize ?? TARGET_AVATAR_DIMENSION;
  const quality = params.quality ?? 0.85;
  const rect = computeAvatarCropRect({
    imageWidth: params.image.naturalWidth || params.image.width,
    imageHeight: params.image.naturalHeight || params.image.height,
    viewportSize: params.viewportSize,
    zoom: params.zoom,
    offsetX: params.offsetX,
    offsetY: params.offsetY,
    outputSize,
  });

  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Unable to prepare image cropper canvas.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    params.image,
    rect.sx,
    rect.sy,
    rect.sSize,
    rect.sSize,
    rect.dx,
    rect.dy,
    rect.dSize,
    rect.dSize
  );

  const tryEncode = (mimeType: string) =>
    new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    });

  // Drawing onto canvas strips EXIF/GPS metadata automatically; prefer WebP with JPEG fallback.
  let blob = await tryEncode('image/webp');
  if (!blob || (blob.type !== 'image/webp' && blob.type !== 'image/jpeg')) {
    blob = await tryEncode('image/jpeg');
  }
  if (!blob) {
    throw new Error('Unable to export cropped photo.');
  }
  const previewUrl = canvas.toDataURL(blob.type || 'image/webp', quality);
  return { blob, previewUrl };
}

interface AvatarCropModalProps {
  file: File;
  onCancel: () => void;
  onSaveCrop: (result: { blob: Blob; previewUrl: string }) => void;
}

const CROP_VIEWPORT_PX = 256;

export const AvatarCropModal: React.FC<AvatarCropModalProps> = ({
  file,
  onCancel,
  onSaveCrop,
}) => {
  const [objectUrl, setObjectUrl] = useState<string>('');
  const [imageReady, setImageReady] = useState(false);
  const [naturalSize, setNaturalSize] = useState({ width: 256, height: 256 });
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const imgRef = useRef<HTMLImageElement | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStartRef = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setObjectUrl(url);
    setImageReady(false);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    setError(null);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const cropMath = useMemo(
    () =>
      computeAvatarCropRect({
        imageWidth: naturalSize.width,
        imageHeight: naturalSize.height,
        viewportSize: CROP_VIEWPORT_PX,
        zoom,
        offsetX: offset.x,
        offsetY: offset.y,
      }),
    [naturalSize.width, naturalSize.height, zoom, offset.x, offset.y]
  );

  const coverScale = useMemo(
    () =>
      Math.max(
        CROP_VIEWPORT_PX / Math.max(1, naturalSize.width),
        CROP_VIEWPORT_PX / Math.max(1, naturalSize.height)
      ),
    [naturalSize.width, naturalSize.height]
  );

  const renderedW = naturalSize.width * coverScale * zoom;
  const renderedH = naturalSize.height * coverScale * zoom;

  const applyZoom = (nextZoomRaw: number) => {
    const nextZoom = Math.max(1, Math.min(4, nextZoomRaw));
    const reclamped = computeAvatarCropRect({
      imageWidth: naturalSize.width,
      imageHeight: naturalSize.height,
      viewportSize: CROP_VIEWPORT_PX,
      zoom: nextZoom,
      offsetX: offset.x,
      offsetY: offset.y,
    });
    setZoom(nextZoom);
    setOffset({ x: reclamped.clampedOffsetX, y: reclamped.clampedOffsetY });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        ox: cropMath.clampedOffsetX,
        oy: cropMath.clampedOffsetY,
      };
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartRef.current = { dist: Math.max(10, dist), zoom };
      dragStartRef.current = null;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const ratio = dist / pinchStartRef.current.dist;
      applyZoom(pinchStartRef.current.zoom * ratio);
      return;
    }

    if (pointersRef.current.size === 1 && dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      const clamped = computeAvatarCropRect({
        imageWidth: naturalSize.width,
        imageHeight: naturalSize.height,
        viewportSize: CROP_VIEWPORT_PX,
        zoom,
        offsetX: dragStartRef.current.ox + dx,
        offsetY: dragStartRef.current.oy + dy,
      });
      setOffset({ x: clamped.clampedOffsetX, y: clamped.clampedOffsetY });
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 1) {
      const remaining = Array.from(pointersRef.current.values())[0];
      dragStartRef.current = {
        x: remaining.x,
        y: remaining.y,
        ox: cropMath.clampedOffsetX,
        oy: cropMath.clampedOffsetY,
      };
    } else if (pointersRef.current.size === 0) {
      dragStartRef.current = null;
    }
  };

  const handleConfirm = async () => {
    if (!imgRef.current || !imageReady || saving) return;
    setSaving(true);
    setError(null);
    try {
      const result = await cropImageFileToWebpBlob({
        image: imgRef.current,
        viewportSize: CROP_VIEWPORT_PX,
        zoom,
        offsetX: cropMath.clampedOffsetX,
        offsetY: cropMath.clampedOffsetY,
        outputSize: 256,
        quality: 0.85,
      });
      onSaveCrop(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to crop image.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crop profile photo"
      className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
    >
      <div className="w-full max-w-sm rounded-3xl liquid-glass-floating border border-white/15 p-5 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-semibold text-[#F5F5F5]">Crop Photo</h3>
            <p className="text-xs text-[#9A9AA4]">Drag to position, pinch or slide to zoom</p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel cropping"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-[#A0A0A0] hover:text-white hover:bg-white/10"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Square crop frame with circular mask */}
        <div className="flex justify-center">
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUpOrCancel}
            onPointerCancel={handlePointerUpOrCancel}
            onWheel={(e) => {
              e.preventDefault();
              applyZoom(zoom - e.deltaY * 0.002);
            }}
            style={{ width: CROP_VIEWPORT_PX, height: CROP_VIEWPORT_PX }}
            className="relative overflow-hidden rounded-2xl bg-[#0B0B0D] touch-none select-none cursor-grab active:cursor-grabbing border border-white/15"
          >
            {objectUrl && (
              <img
                ref={imgRef}
                src={objectUrl}
                alt="Crop preview"
                draggable={false}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  setNaturalSize({
                    width: Math.max(1, img.naturalWidth),
                    height: Math.max(1, img.naturalHeight),
                  });
                  setImageReady(true);
                }}
                onError={() => setError('Could not load this image. Try another JPEG, PNG, or WebP photo.')}
                style={{
                  width: `${renderedW}px`,
                  height: `${renderedH}px`,
                  maxWidth: 'none',
                  left: `${(CROP_VIEWPORT_PX - renderedW) / 2 + cropMath.clampedOffsetX}px`,
                  top: `${(CROP_VIEWPORT_PX - renderedH) / 2 + cropMath.clampedOffsetY}px`,
                }}
                className="absolute pointer-events-none select-none"
              />
            )}

            {/* Circular cutout mask overlay */}
            <div
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none rounded-full border-2 border-white/85"
              style={{
                boxShadow: '0 0 0 9999px rgba(8, 8, 12, 0.62)',
              }}
            />
          </div>
        </div>

        {/* Zoom controls */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => applyZoom(zoom - 0.25)}
            aria-label="Zoom out"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#171717] border border-white/10 text-[#D4D4D4] hover:text-white"
          >
            <Minus className="w-4 h-4" />
          </button>
          <input
            type="range"
            aria-label="Zoom level"
            min={1}
            max={4}
            step={0.05}
            value={zoom}
            onChange={(e) => applyZoom(Number(e.target.value))}
            className="flex-1 accent-white cursor-pointer"
          />
          <button
            type="button"
            onClick={() => applyZoom(zoom + 0.25)}
            aria-label="Zoom in"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl bg-[#171717] border border-white/10 text-[#D4D4D4] hover:text-white"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <p role="alert" className="text-xs text-red-300 text-center">
            {error}
          </p>
        )}

        <div className="flex items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="flex-1 min-h-[44px] rounded-xl bg-[#171717] border border-white/15 text-xs font-medium text-[#E5E5E5] hover:bg-white/10 disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            disabled={!imageReady || saving}
            className="flex-1 min-h-[44px] rounded-xl bg-[#F5F5F5] text-[#080808] text-xs font-semibold hover:bg-white disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Save</span>
          </button>
        </div>
      </div>
    </div>
  );
};
