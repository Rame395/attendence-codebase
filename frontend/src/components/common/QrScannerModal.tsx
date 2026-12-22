import { useEffect, useId, useRef, useState } from "react";
import { Html5Qrcode } from "html5-qrcode";
import { Camera, X, AlertTriangle } from "lucide-react";
import { useModalAccessibility } from "../../lib/hooks/useModalAccessibility";

interface QrScannerModalProps {
  open: boolean;
  onClose: () => void;
  onScanned: (qrToken: string) => void;
}

/** Extract the branch QR token whether the scanned payload is a full /scan?qr=... URL or a raw token string. */
function extractQrToken(rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    const param = url.searchParams.get("qr");
    if (param) return param.trim();
  } catch {
    // not a full URL, check query-style or raw token
    const match = trimmed.match(/[?&]qr=([^&]+)/i);
    if (match?.[1]) return decodeURIComponent(match[1]).trim();
  }
  return trimmed;
}

/** Camera modal using html5-qrcode to scan a branch attendance QR code. */
export default function QrScannerModal({ open, onClose, onScanned }: QrScannerModalProps) {
  const rawId = useId();
  const readerId = `qr-reader-${rawId.replace(/:/g, "")}`;
  const modalRef = useModalAccessibility<HTMLDivElement>(onClose, open);
  const [error, setError] = useState<string>("");
  const [starting, setStarting] = useState(false);
  const handledRef = useRef(false);
  const onScannedRef = useRef(onScanned);
  onScannedRef.current = onScanned;

  useEffect(() => {
    if (!open) {
      setError("");
      handledRef.current = false;
      return;
    }

    if (!document.getElementById(readerId)) return;

    let cancelled = false;
    let scanner: Html5Qrcode | null = null;

    const stopScanner = async () => {
      if (!scanner) return;
      try {
        if (scanner.isScanning) {
          await scanner.stop();
        }
      } catch {
        // ignore stop errors
      }
      try {
        scanner.clear();
      } catch {
        // ignore clear errors
      }
    };

    (async () => {
      try {
        setStarting(true);
        setError("");
        scanner = new Html5Qrcode(readerId);
        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          async (decodedText) => {
            if (handledRef.current || cancelled) return;
            const token = extractQrToken(decodedText);
            if (!token || token.length < 8) return;
            handledRef.current = true;
            await stopScanner();
            onScannedRef.current(token);
          },
          () => {
            // ignore per-frame scan misses
          },
        );
      } catch (err: any) {
        if (!cancelled) {
          const msg = err?.message || String(err || "");
          if (/permission|notallowed/i.test(msg)) {
            setError("Camera permission denied. Please allow camera access in your browser settings or scan using your phone's native camera app.");
          } else {
            setError("Could not start camera. You can also scan the branch QR using your phone's native camera app.");
          }
        }
      } finally {
        if (!cancelled) setStarting(false);
      }
    })();

    return () => {
      cancelled = true;
      void stopScanner();
    };
  }, [open, readerId]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[9998] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="qr-scanner-title"
        tabIndex={-1}
        className="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden outline-none"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
              <Camera size={16} />
            </div>
            <div>
              <h3 id="qr-scanner-title" className="text-sm font-bold text-slate-900">
                Scan Branch QR
              </h3>
              <p className="text-[11px] text-slate-500">Point camera at your office QR poster</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close scanner"
            className="p-1.5 rounded-xl hover:bg-slate-100 text-slate-400"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center space-y-2">
              <AlertTriangle size={22} className="text-red-500 mx-auto" />
              <p className="text-xs text-red-700 leading-relaxed">{error}</p>
            </div>
          )}
          <div className={error ? "hidden" : "relative rounded-xl overflow-hidden bg-slate-950 min-h-[260px] flex items-center justify-center"}>
            <div id={readerId} className="w-full" />
            {starting && !error && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white text-xs bg-slate-950/80">
                <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                Starting camera...
              </div>
            )}
          </div>

          <p className="text-[11px] text-slate-400 text-center">
            Your GPS location will be verified automatically after scanning.
          </p>
        </div>
      </div>
    </div>
  );
}
