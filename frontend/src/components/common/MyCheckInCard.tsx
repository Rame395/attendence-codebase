import { useCallback, useEffect, useState } from "react";
import { LogIn, LogOut, MapPin, CheckCircle2, QrCode } from "lucide-react";
import { toast } from "sonner";
import axiosInstance from "../../config/ApiClient";
import { getErrorMessage } from "../../lib/getErrorMessage";
import { useAppSelector } from "../../lib/hooks/redux";
import { useTodayHoliday } from "../../lib/hooks/useTodayHoliday";
import { useQrAttendance } from "../../lib/hooks/useQrAttendance";
import { formatTime } from "../../lib/nepali-date";
import LocationConfirmDialog, { EarlyCheckoutReasonModal, QrUrlConfirmModal } from "./LocationConfirmDialog";
import QrScannerModal from "./QrScannerModal";

interface ITodayStatus {
  checkedIn: boolean;
  checkedOut: boolean;
  hasOpenSession?: boolean;
  sessions?: { checkIn: { time: string }; checkOut?: { time: string }; durationMinutes?: number }[];
  shiftConfig?: {
    shiftName: string;
    startTime: string;
    endTime: string;
    minimumWorkingMinutes: number;
    halfDayMinimumMinutes: number;
  };
  today: {
    _id: string;
    checkIn?: { time: string; distance?: number };
    checkOut?: { time: string; distance?: number };
    status: string;
    workingMinutes: number;
  } | null;
}

// manager / hr_admin le aafai check-in/out garne card (admin dashboard ma)
export default function MyCheckInCard() {
  const { authUser } = useAppSelector((state) => state.auth);
  const canUseQr = authUser?.role === "manager";
  const [status, setStatus] = useState<ITodayStatus>({ checkedIn: false, checkedOut: false, today: null });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"checkin" | "checkout">("checkin");
  // aaja lagne holiday - check-in button ko satta notice
  const { holiday: todayHoliday } = useTodayHoliday();

  const fetchStatus = useCallback(async (silent = false) => {
    try {
      const res = (await axiosInstance.get("/attendance/today")) as unknown as { data: ITodayStatus };
      setStatus(res.data);
      setUnavailable(false);
    } catch (error) {
      const msg = getErrorMessage(error, "");
      if (msg.toLowerCase().includes("employee profile")) {
        setUnavailable(true);
      } else if (!silent) {
        toast.error(msg || "Failed to load today's status");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (active) await fetchStatus();
    })();
    return () => {
      active = false;
    };
  }, [fetchStatus]);

  const handleConfirm = async (location: { latitude: number; longitude: number; accuracy: number; reason?: string }) => {
    try {
      setSubmitting(true);
      setConfirmOpen(false);
      if (confirmAction === "checkin") {
        await axiosInstance.post("/attendance/check-in", location);
        toast.success("Check-in successful! Location verified.");
      } else {
        const res = (await axiosInstance.post("/attendance/check-out", location)) as unknown as {
          data?: { status?: string; earlyLeaveStatus?: string };
        };
        if (res?.data?.status === "absent") {
          toast.info(
            res?.data?.earlyLeaveStatus === "pending"
              ? "Checked out early. Reason submitted for Admin/Manager approval."
              : "Checked out before half-day minimum hours — marked absent unless approved.",
          );
        } else if (res?.data?.status === "half_day") {
          toast.success("Checked out — marked Half Day.");
        } else {
          toast.success("Check-out successful!");
        }
      }
      fetchStatus(true);
    } catch (error) {
      toast.error(getErrorMessage(error, confirmAction === "checkin" ? "Check-in failed" : "Check-out failed"));
    } finally {
      setSubmitting(false);
    }
  };

  const openConfirm = (action: "checkin" | "checkout") => {
    setConfirmAction(action);
    setConfirmOpen(true);
  };

  const sessionsList = status.sessions || [];
  const hasOpenSession = status.hasOpenSession ?? (status.checkedIn && !status.checkedOut);
  const closedSessionMinutes = sessionsList.reduce(
    (sum, s) => sum + (s.checkOut?.time ? Number(s.durationMinutes || 0) : 0),
    0,
  );
  const activeSession =
    sessionsList.find((s) => s.checkIn?.time && !s.checkOut?.time) ||
    (!status.checkedOut && status.today?.checkIn?.time ? { checkIn: status.today.checkIn } : null);
  const activeElapsed = activeSession
    ? Math.max(0, Math.round((Date.now() - new Date(activeSession.checkIn.time).getTime()) / 60000))
    : 0;
  const projectedCheckoutMinutes = closedSessionMinutes + activeElapsed;

  const {
    scannerOpen,
    setScannerOpen,
    qrSubmitting,
    handleQrScanned,
    earlyReasonModalOpen,
    submitEarlyQrCheckout,
    cancelEarlyQrCheckout,
    pendingQrConfirm,
    confirmPendingQr,
    cancelPendingQr,
  } = useQrAttendance({
    enabled: canUseQr,
    statusLoaded: !loading,
    earlyCheckoutInfo: status.shiftConfig
      ? {
          hasOpenSession,
          projectedMinutes: projectedCheckoutMinutes,
          halfDayMinimumMinutes: status.shiftConfig.halfDayMinimumMinutes,
          shiftName: status.shiftConfig.shiftName,
        }
      : null,
    onSuccess: () => void fetchStatus(true),
  });

  if (loading) {
    return (
      <div className="rounded-2xl bg-white border border-border p-5 flex items-center gap-3 text-slate-500 text-sm">
        <div className="w-5 h-5 border-2 border-primary border-t-transparent rounded-full animate-spin" />
        Loading your attendance...
      </div>
    );
  }

  if (unavailable) {
    return (
      <div className="rounded-2xl bg-white border border-border p-5 text-sm text-slate-500">
        Check-in is not available for this account (no employee profile linked).
      </div>
    );
  }

  const done = status.checkedIn && !hasOpenSession;

  return (
    <>
      <div className="rounded-2xl bg-primary p-5 sm:p-6 text-white shadow-lg shadow-primary/20">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-xs uppercase tracking-widest text-white/60 font-semibold">My Attendance Today</p>
              {status.shiftConfig && (
                <span className="px-2 py-0.5 rounded-full bg-white/15 text-[10px] font-medium text-white/90">
                  {status.shiftConfig.shiftName} ({status.shiftConfig.startTime}–{status.shiftConfig.endTime})
                </span>
              )}
              {sessionsList.length > 1 && (
                <span className="px-2 py-0.5 rounded-full bg-white/15 text-[10px] font-medium text-white/90">
                  {sessionsList.length} sessions
                </span>
              )}
            </div>
            <div className="mt-1.5 flex items-center gap-2 flex-wrap">
              {!status.checkedIn ? (
                todayHoliday ? (
                  <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-white">
                    <MapPin size={14} /> Today is {todayHoliday.title} — Office closed, enjoy your holiday!
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 text-sm font-medium text-white/85">
                    <MapPin size={14} /> You haven't checked in yet
                  </span>
                )
              ) : done ? (
                <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                  <CheckCircle2 size={15} /> Session closed
                  {status.today?.workingMinutes ? <span className="text-white/70">· {(status.today.workingMinutes / 60).toFixed(1)}h worked</span> : null}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-sm font-medium">
                  <span className="w-2 h-2 rounded-full bg-green-300 animate-pulse" /> Checked in
                  {activeSession?.checkIn?.time ? <span className="text-white/70">at {formatTime(activeSession.checkIn.time)}</span> : null}
                  <span className="text-white/70">· tap Check Out when you leave</span>
                </span>
              )}
            </div>
            {status.today?.checkOut?.time && (
              <p className="text-[11px] text-white/60 mt-1">
                In {status.today?.checkIn?.time ? formatTime(status.today.checkIn.time) : "-"} · Out {formatTime(status.today.checkOut.time)}
              </p>
            )}
          </div>
          {!(todayHoliday && !status.checkedIn) ? (
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                onClick={() => openConfirm(hasOpenSession ? "checkout" : "checkin")}
                disabled={submitting || qrSubmitting}
                className="shrink-0 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-white text-primary text-sm font-bold shadow hover:scale-[1.02] transition-all disabled:opacity-60 disabled:pointer-events-none"
              >
                {hasOpenSession ? <LogOut size={16} /> : <LogIn size={16} />}
                {submitting ? "Submitting..." : hasOpenSession ? "Check Out" : done ? "Check In Again" : "Check In"}
              </button>
              {canUseQr && (
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  disabled={submitting || qrSubmitting}
                  aria-label="Scan branch QR for attendance"
                  className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl bg-white/15 hover:bg-white/25 text-white border border-white/20 text-sm font-semibold transition-all disabled:opacity-60 disabled:pointer-events-none"
                >
                  <QrCode size={16} />
                  <span>{qrSubmitting ? "Scanning..." : "Scan QR"}</span>
                </button>
              )}
            </div>
          ) : null}
        </div>
      </div>

      <LocationConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleConfirm}
        label={confirmAction === "checkin" ? "Check In" : "Check Out"}
        isEarlyCheckout={
          confirmAction === "checkout" &&
          status.shiftConfig != null &&
          projectedCheckoutMinutes < status.shiftConfig.halfDayMinimumMinutes
        }
        earlyCheckoutWarning={
          status.shiftConfig
            ? `Worked ${projectedCheckoutMinutes}m so far. Half-day requires ${status.shiftConfig.halfDayMinimumMinutes}m (${status.shiftConfig.shiftName}).`
            : undefined
        }
      />

      {canUseQr && (
        <>
          <QrScannerModal
            open={scannerOpen}
            onClose={() => setScannerOpen(false)}
            onScanned={handleQrScanned}
          />
          <EarlyCheckoutReasonModal
            open={earlyReasonModalOpen}
            warning={
              status.shiftConfig
                ? `Worked ${projectedCheckoutMinutes}m so far. Half-day requires ${status.shiftConfig.halfDayMinimumMinutes}m (${status.shiftConfig.shiftName}).`
                : undefined
            }
            submitting={qrSubmitting}
            onSubmit={(reason) => void submitEarlyQrCheckout(reason)}
            onCancel={cancelEarlyQrCheckout}
          />
          <QrUrlConfirmModal
            open={Boolean(pendingQrConfirm)}
            mode={pendingQrConfirm?.mode || "check_in"}
            submitting={qrSubmitting}
            onConfirm={() => void confirmPendingQr()}
            onCancel={cancelPendingQr}
          />
        </>
      )}
    </>
  );
}
