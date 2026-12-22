import { useEffect, useState } from "react";
import { MapPin, AlertTriangle, RefreshCw, CheckCircle2, QrCode, X } from "lucide-react";
import { useGps } from "../../lib/hooks/useGps";

interface ILocationConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (location: { latitude: number; longitude: number; accuracy: number; reason?: string }) => void;
  label: string;
  isEarlyCheckout?: boolean;
  earlyCheckoutWarning?: string;
}

// check-in / check-out confirmation dialog - har choti fresh GPS lincha
export default function LocationConfirmDialog({ open, onClose, onConfirm, label, isEarlyCheckout, earlyCheckoutWarning }: ILocationConfirmDialogProps) {
  const gps = useGps();
  const [loc, setLoc] = useState<{ latitude: number; longitude: number; accuracy: number } | null>(null);
  const [retryCount, setRetryCount] = useState(0);
  const [checkoutMode, setCheckoutMode] = useState<"early_leave" | "break">("early_leave");
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState("");

  // dialog kholo ki sathi GPS linne
  useEffect(() => {
    if (!open) {
      setLoc(null);
      setRetryCount(0);
      setCheckoutMode("early_leave");
      setReason("");
      setReasonError("");
      return;
    }
    requestLocation();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, retryCount]);

  const requestLocation = async () => {
    try {
      const position = await gps.getLocation();
      setLoc(position);
    } catch {
      setLoc(null);
    }
  };

  const handleRetry = () => {
    setLoc(null);
    setRetryCount((c) => c + 1);
  };

  if (!open) return null;

  const accuracy = loc?.accuracy;
  const accuracyLabel =
    accuracy == null
      ? null
      : accuracy <= 30
        ? { text: `${Math.round(accuracy)}m — Excellent`, color: "text-emerald-600 bg-emerald-50 border-emerald-200" }
        : accuracy <= 100
          ? { text: `${Math.round(accuracy)}m — Good`, color: "text-blue-600 bg-blue-50 border-blue-200" }
          : accuracy <= 200
            ? { text: `${Math.round(accuracy)}m — Fair`, color: "text-amber-600 bg-amber-50 border-amber-200" }
            : { text: `${Math.round(accuracy)}m — Poor`, color: "text-red-600 bg-red-50 border-red-200" };

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      {/* backdrop */}
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />

      {/* dialog */}
      <div className="relative z-10 w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-border overflow-hidden animate-in fade-in zoom-in-95 duration-150">
        {/* header */}
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h3 className="text-base font-bold text-slate-900">{label}</h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400 transition-colors">
            <X size={18} />
          </button>
        </div>

        {/* body */}
        <div className="px-5 pb-5 space-y-4">
          {gps.loading && !loc ? (
            <div className="flex flex-col items-center gap-3 py-6">
              <div className="w-10 h-10 rounded-full bg-primary/10 flex items-center justify-center">
                <MapPin size={20} className="text-primary animate-pulse" />
              </div>
              <p className="text-sm text-slate-600">Getting your location…</p>
              <p className="text-xs text-slate-400">Make sure GPS / high-accuracy location is turned on</p>
            </div>
          ) : gps.error && !loc ? (
            <div className="flex flex-col items-center gap-3 py-4">
              <div className="w-10 h-10 rounded-full bg-red-50 flex items-center justify-center">
                <AlertTriangle size={20} className="text-red-500" />
              </div>
              <p className="text-sm text-red-600 text-center leading-relaxed">{gps.error}</p>
              <button
                onClick={handleRetry}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 text-sm font-medium text-slate-700 hover:bg-slate-200 transition-colors"
              >
                <RefreshCw size={14} /> Retry
              </button>
            </div>
          ) : loc && accuracyLabel ? (
            <>
              {/* accuracy badge */}
              <div className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border text-sm font-medium ${accuracyLabel.color}`}>
                <MapPin size={14} />
                GPS Accuracy: {accuracyLabel.text}
              </div>

              {accuracy != null && accuracy > 150 && (
                <p className="text-xs text-amber-600 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                  Accuracy is low. Try going near a window, outdoors, or enabling High-accuracy mode in phone settings. You can retry.
                </p>
              )}

              {isEarlyCheckout && (
                <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2.5">
                  <p className="text-xs font-medium text-amber-800">
                    {earlyCheckoutWarning || "You have not reached half-day minimum hours yet."}
                  </p>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutMode("early_leave");
                        setReasonError("");
                      }}
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-semibold border transition-colors text-left ${
                        checkoutMode === "early_leave"
                          ? "bg-amber-600 text-white border-amber-600"
                          : "bg-white text-slate-700 border-amber-200 hover:bg-amber-100/60"
                      }`}
                    >
                      Leaving early today
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutMode("break");
                        setReasonError("");
                      }}
                      className={`px-2.5 py-2 rounded-lg text-[11px] font-semibold border transition-colors text-left ${
                        checkoutMode === "break"
                          ? "bg-primary text-white border-primary"
                          : "bg-white text-slate-700 border-amber-200 hover:bg-amber-100/60"
                      }`}
                    >
                      Taking a break
                    </button>
                  </div>
                  {checkoutMode === "early_leave" ? (
                    <div className="space-y-1">
                      <textarea
                        rows={2}
                        value={reason}
                        onChange={(e) => {
                          setReason(e.target.value);
                          if (reasonError) setReasonError("");
                        }}
                        placeholder="Enter reason for leaving early (required for Half-Day approval)..."
                        className="w-full rounded-lg border border-amber-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-amber-400"
                      />
                      {reasonError && <p className="text-[11px] font-medium text-red-600">{reasonError}</p>}
                      <p className="text-[10px] text-amber-700">
                        Sent to Admin/Manager for Half-Day approval instead of Absent.
                      </p>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-600 bg-white/80 rounded-lg px-2.5 py-2 border border-amber-200/70">
                      No reason needed for breaks. You can check back in later; if you don&apos;t return to reach half-day hours, today stays Absent.
                    </p>
                  )}
                </div>
              )}

              {/* confirm / retry buttons */}
              <div className="flex gap-3">
                <button
                  onClick={handleRetry}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  <RefreshCw size={14} /> Retry Location
                </button>
                <button
                  onClick={() => {
                    if (isEarlyCheckout && checkoutMode === "early_leave" && !reason.trim()) {
                      setReasonError("Please enter a reason or switch to 'Taking a break'.");
                      return;
                    }
                    onConfirm({
                      ...loc,
                      reason: isEarlyCheckout && checkoutMode === "early_leave" ? reason.trim() : undefined,
                    });
                  }}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-xl bg-primary text-white text-sm font-bold hover:bg-primary-hover active:scale-[0.98] transition-all shadow-sm"
                >
                  <CheckCircle2 size={15} /> Confirm
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}

interface IEarlyCheckoutReasonModalProps {
  open: boolean;
  warning?: string;
  submitting?: boolean;
  onSubmit: (reason?: string) => void;
  onCancel: () => void;
}

export function EarlyCheckoutReasonModal({
  open,
  warning,
  submitting,
  onSubmit,
  onCancel,
}: IEarlyCheckoutReasonModalProps) {
  const [mode, setMode] = useState<"early_leave" | "break">("early_leave");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) {
      setMode("early_leave");
      setReason("");
      setError("");
    }
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onCancel} />
      <div className="relative z-10 w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-border overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h3 className="text-base font-bold text-slate-900">Early Check-Out</h3>
          <button type="button" onClick={onCancel} aria-label="Cancel early check-out" className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
            <X size={18} />
          </button>
        </div>
        <div className="px-5 pb-5 space-y-3">
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 space-y-2.5">
            <p className="text-xs font-medium text-amber-800">
              {warning || "You have not reached half-day minimum hours yet."}
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setMode("early_leave");
                  setError("");
                }}
                className={`px-2.5 py-2 rounded-lg text-[11px] font-semibold border transition-colors text-left ${
                  mode === "early_leave"
                    ? "bg-amber-600 text-white border-amber-600"
                    : "bg-white text-slate-700 border-amber-200 hover:bg-amber-100/60"
                }`}
              >
                Leaving early today
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode("break");
                  setError("");
                }}
                className={`px-2.5 py-2 rounded-lg text-[11px] font-semibold border transition-colors text-left ${
                  mode === "break"
                    ? "bg-primary text-white border-primary"
                    : "bg-white text-slate-700 border-amber-200 hover:bg-amber-100/60"
                }`}
              >
                Taking a break
              </button>
            </div>
            {mode === "early_leave" ? (
              <div className="space-y-1">
                <textarea
                  rows={2}
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    if (error) setError("");
                  }}
                  placeholder="Enter reason for leaving early (sent to Admin/Manager)..."
                  className="w-full rounded-lg border border-amber-200 bg-white px-2.5 py-2 text-xs text-slate-700 outline-none focus:border-amber-400"
                />
                {error && <p className="text-[11px] font-medium text-red-600">{error}</p>}
              </div>
            ) : (
              <p className="text-[11px] text-slate-600 bg-white/80 rounded-lg px-2.5 py-2 border border-amber-200/70">
                No reason needed for breaks. Scan QR or Check In again when you return.
              </p>
            )}
          </div>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                if (mode === "early_leave" && !reason.trim()) {
                  setError("Please enter a reason or select 'Taking a break'.");
                  return;
                }
                onSubmit(mode === "early_leave" ? reason.trim() : undefined);
              }}
              className="flex-1 px-4 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover disabled:opacity-50"
            >
              {submitting ? "Submitting..." : "Confirm QR Out"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

interface IQrUrlConfirmModalProps {
  open: boolean;
  mode: "check_in" | "check_out";
  submitting?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function QrUrlConfirmModal({ open, mode, submitting, onConfirm, onCancel }: IQrUrlConfirmModalProps) {
  if (!open) return null;
  const isCheckOut = mode === "check_out";
  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onCancel} />
      <div className="relative z-10 w-full max-w-sm rounded-2xl bg-white shadow-2xl border border-border overflow-hidden">
        <div className="flex items-center justify-between px-5 pt-5 pb-3">
          <h3 className="text-base font-bold text-slate-900 flex items-center gap-2">
            <QrCode size={18} className="text-primary" />
            {isCheckOut ? "Confirm QR Check-Out" : "Confirm QR Check-In"}
          </h3>
          <button type="button" onClick={onCancel} aria-label="Cancel QR attendance" className="p-1 rounded-lg hover:bg-slate-100 text-slate-400">
            <X size={18} />
          </button>
        </div>
        <div className="px-5 pb-5 space-y-4">
          <p className="text-sm text-slate-600">
            {isCheckOut
              ? "Branch QR detected. Do you want to check out now using your GPS location?"
              : "Branch QR detected. Do you want to check in now using your GPS location?"}
          </p>
          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 px-4 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={onConfirm}
              className="flex-1 px-4 py-2.5 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover disabled:opacity-50"
            >
              {submitting ? "Submitting..." : isCheckOut ? "Confirm Check-Out" : "Confirm Check-In"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
