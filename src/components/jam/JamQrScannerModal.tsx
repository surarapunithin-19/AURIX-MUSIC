import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import jsQR from 'jsqr';
import { Camera, X } from 'lucide-react';
import { extractJamCodeFromQrText } from '../../utils/deepLinkRoutes';

interface JamQrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onDetectedCode: (code: string) => void;
}

interface BarcodeDetectorLike {
  detect: (source: CanvasImageSource) => Promise<Array<{ rawValue?: string }>>;
}

export const JamQrScannerModal: React.FC<JamQrScannerModalProps> = ({
  open,
  onClose,
  onDetectedCode,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState('Starting camera…');

  useEffect(() => {
    if (!open) return;
    let active = true;
    let stream: MediaStream | null = null;
    let rafId: number | null = null;
    let lastScanMs = 0;

    const stopAll = () => {
      active = false;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      if (stream) {
        for (const track of stream.getTracks()) {
          track.stop();
        }
        stream = null;
      }
    };

    const startScanner = async () => {
      setCameraError(null);
      setStatusText('Starting camera…');

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Camera scanning is not available in this browser. Enter the room code instead.');
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        if (!active) {
          stopAll();
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setStatusText('Point your camera at a Jam QR code');

        // Use native BarcodeDetector if available, otherwise fall back to jsQR on canvas
        let nativeDetector: BarcodeDetectorLike | null = null;
        if ('BarcodeDetector' in window) {
          try {
            const Ctor = (window as unknown as {
              BarcodeDetector: new (opts?: { formats?: string[] }) => BarcodeDetectorLike;
            }).BarcodeDetector;
            nativeDetector = new Ctor({ formats: ['qr_code'] });
          } catch {
            nativeDetector = null;
          }
        }

        const scanFrame = async () => {
          if (!active) return;
          const now = performance.now();
          if (now - lastScanMs >= 220 && video.readyState >= 2 && video.videoWidth > 0) {
            lastScanMs = now;
            let rawValue: string | null = null;

            if (nativeDetector) {
              try {
                const found = await nativeDetector.detect(video);
                rawValue = found[0]?.rawValue ?? null;
              } catch {
                nativeDetector = null;
              }
            }

            if (!rawValue && canvasRef.current) {
              const canvas = canvasRef.current;
              const targetW = Math.min(640, video.videoWidth);
              const scale = targetW / video.videoWidth;
              const targetH = Math.max(1, Math.round(video.videoHeight * scale));
              if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
              }
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, targetW, targetH);
                const imgData = ctx.getImageData(0, 0, targetW, targetH);
                const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                  inversionAttempts: 'dontInvert',
                });
                rawValue = decoded?.data ?? null;
              }
            }

            if (rawValue) {
              const extracted = extractJamCodeFromQrText(rawValue);
              if (extracted) {
                stopAll();
                onDetectedCode(extracted);
                return;
              }
            }
          }
          rafId = window.requestAnimationFrame(() => {
            void scanFrame();
          });
        };

        rafId = window.requestAnimationFrame(() => {
          void scanFrame();
        });
      } catch {
        if (!active) return;
        setCameraError(
          'Camera permission was denied or no camera is available. You can enter the room code manually.'
        );
      }
    };

    void startScanner();

    return () => {
      stopAll();
    };
  }, [open, onDetectedCode]);

  if (!open) return null;

  const modalContent = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Scan QR code to join Jam"
      data-testid="jam-qr-scanner-modal"
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/80 backdrop-blur-md p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'rgba(255, 255, 255, 0.08)',
          backdropFilter: 'blur(36px) saturate(1.8) brightness(1.05)',
          WebkitBackdropFilter: 'blur(36px) saturate(1.8) brightness(1.05)',
          boxShadow:
            'inset 0 1px 0 rgba(255, 255, 255, 0.35), 0 24px 70px rgba(0, 0, 0, 0.6)',
        }}
        className="w-full max-w-sm rounded-t-[28px] sm:rounded-[28px] border border-white/[0.22] p-5 space-y-4"
      >
        <div className="w-10 h-1 rounded-full bg-white/30 mx-auto sm:hidden" />

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-white">
            <Camera className="w-4 h-4 text-[#FFB347]" />
            <h2 className="text-base font-semibold">Scan to join Jam</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close QR scanner"
            className="glass-tap w-10 h-10 rounded-full flex items-center justify-center text-white/80 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {cameraError ? (
          <div className="rounded-2xl bg-black/40 border border-white/15 p-4 text-xs text-white/80 leading-relaxed">
            {cameraError}
          </div>
        ) : (
          <div className="relative aspect-square w-full rounded-[22px] overflow-hidden bg-black border border-white/20">
            <video
              ref={videoRef}
              playsInline
              muted
              className="w-full h-full object-cover"
            />
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="w-48 h-48 rounded-2xl border-2 border-[#FFB347]/80 shadow-[0_0_0_999px_rgba(0,0,0,0.35)]" />
            </div>
            <canvas ref={canvasRef} className="hidden" />
          </div>
        )}

        <p className="text-xs text-center text-white/75">{statusText}</p>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
