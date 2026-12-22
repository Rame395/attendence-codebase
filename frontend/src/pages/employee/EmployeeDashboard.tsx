import { useCallback, useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  LogIn,
  LogOut,
  MapPin,
  CheckCircle2,
  TrendingUp,
  Wrench,
  CalendarDays,
  CalendarCheck,
  Bell,
  ChevronRight,
  QrCode,
} from "lucide-react";
import { toast } from "sonner";
import axiosInstance from "../../config/ApiClient";
import { useTodayHoliday } from "../../lib/hooks/useTodayHoliday";
import { useQrAttendance } from "../../lib/hooks/useQrAttendance";
import { formatDateDual, formatWorkingMinutes, formatTime } from "../../lib/nepali-date";
import { useCalendarPreference } from "../../lib/hooks/useCalendarPreference";
import PWAInstallBanner from "../../components/pwa/PWAInstallBanner";
import Avatar from "../../components/common/Avatar";
import LocationConfirmDialog, { EarlyCheckoutReasonModal, QrUrlConfirmModal } from "../../components/common/LocationConfirmDialog";
import QrScannerModal from "../../components/common/QrScannerModal";

interface ISessionEntry {
  checkIn: { time: string; distance?: number; accuracy?: number };
  checkOut?: { time: string; distance?: number; accuracy?: number };
  durationMinutes?: number;
}

interface ITodayStatus {
  checkedIn: boolean;
  checkedOut: boolean;
  hasOpenSession?: boolean;
  sessions?: ISessionEntry[];
  shiftConfig?: {
    shiftName: string;
    startTime: string;
    endTime: string;
    minimumWorkingMinutes: number;
    halfDayMinimumMinutes: number;
  };
  today: {
    _id: string;
    checkIn?: { time: string; distance: number; accuracy: number };
    checkOut?: { time: string; distance: number; accuracy: number };
    status: string;
    workingMinutes: number;
    earlyLeaveStatus?: string;
    earlyLeaveReason?: string;
    branch?: { name: string; latitude: number; longitude: number; geofenceRadius: number };
  } | null;
}

interface IRate {
  workingDays: number;
  presentDays: number;
  late: number;
  absent: number;
  leave: number;
  rate: number;
}

const quickLinks = [
  { to: "/employee/corrections", label: "Correction", desc: "Fix wrong time", icon: Wrench, color: "brand" },
  { to: "/employee/events", label: "Events", desc: "Company calendar", icon: CalendarDays, color: "brand" },
  { to: "/employee/leaves", label: "My Leaves", desc: "Requests & balance", icon: CalendarCheck, color: "brand" },
  { to: "/employee/notifications", label: "Notifications", desc: "Latest updates", icon: Bell, color: "brand" },
] as const;

const colorMap: Record<string, string> = {
  brand: "bg-secondary text-primary",
  orange: "bg-orange-50 text-orange-500",
  purple: "bg-secondary text-primary",
  sky: "bg-secondary text-primary",
  amber: "bg-amber-50 text-amber-500",
};

// employee dashboard
export default function EmployeeDashboard() {
  const calPref = useCalendarPreference();
  const [status, setStatus] = useState<ITodayStatus>({ checkedIn: false, checkedOut: false, today: null });
  const [rate, setRate] = useState<IRate | null>(null);
  const [employeeName, setEmployeeName] = useState<string>("");
  const [employeeImage, setEmployeeImage] = useState<{ url: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [clock, setClock] = useState(() => new Date());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<"checkin" | "checkout">("checkin");
  // aaja lagne holiday - check-in button ko satta notice
  const { holiday: todayHoliday } = useTodayHoliday();

  useEffect(() => {
    const t = setInterval(() => setClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  // initial load - effect le ek choti data tanchha (refresh garda pani fetchData call hunchha)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [statusRes, rateRes] = (await Promise.all([
          axiosInstance.get("/attendance/today"),
          axiosInstance.get("/attendance/rate"),
        ])) as unknown as [{ data: ITodayStatus }, { data: IRate }];
        if (!active) return;
        setStatus(statusRes.data);
        setRate(rateRes.data);

        // employee naam /employees/me bata - username lai priority
        const meRes = (await axiosInstance.get("/employees/me").catch(() => null)) as unknown as {
          data?: { username?: string | null; employee?: { name?: string; profileImage?: { url: string } | null } | null };
        } | null;
        if (active && (meRes?.data?.username || meRes?.data?.employee?.name)) {
          setEmployeeName(meRes.data.username || meRes.data.employee!.name!);
          setEmployeeImage(meRes.data.employee?.profileImage || null);
        }
      } catch {
        if (active) toast.error("Failed to load attendance status");
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const fetchData = useCallback(async () => {
    try {
      const [statusRes, rateRes] = (await Promise.all([
        axiosInstance.get("/attendance/today"),
        axiosInstance.get("/attendance/rate"),
      ])) as unknown as [{ data: ITodayStatus }, { data: IRate }];
      setStatus(statusRes.data);
      setRate(rateRes.data);

      // employee naam /employees/me bata - username lai priority
      const meRes = (await axiosInstance.get("/employees/me").catch(() => null)) as unknown as {
        data?: { username?: string | null; employee?: { name?: string; profileImage?: { url: string } | null } | null };
      } | null;
      if (meRes?.data?.username || meRes?.data?.employee?.name) {
        setEmployeeName(meRes.data.username || meRes.data.employee!.name!);
        setEmployeeImage(meRes.data.employee?.profileImage || null);
      }
    } catch {
      toast.error("Failed to load attendance status");
    } finally {
      setLoading(false);
    }
  }, []);

  // GPS lincha ra backend lai pathaucha - backend le nai geofence verify garxa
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
      fetchData();
    } catch (error) {
      toast.error((error as { message?: string })?.message || (confirmAction === "checkin" ? "Check-in failed" : "Check-out failed"));
    } finally {
      setSubmitting(false);
    }
  };

  const openConfirm = (action: "checkin" | "checkout") => {
    setConfirmAction(action);
    setConfirmOpen(true);
  };

  const now = clock;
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
    ? Math.max(0, Math.round((now.getTime() - new Date(activeSession.checkIn.time).getTime()) / 60000))
    : 0;
  const projectedCheckoutMinutes = closedSessionMinutes + activeElapsed;
  const liveMinutes = hasOpenSession ? projectedCheckoutMinutes : null;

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
    enabled: true,
    statusLoaded: !loading,
    earlyCheckoutInfo: status.shiftConfig
      ? {
          hasOpenSession,
          projectedMinutes: projectedCheckoutMinutes,
          halfDayMinimumMinutes: status.shiftConfig.halfDayMinimumMinutes,
          shiftName: status.shiftConfig.shiftName,
        }
      : null,
    onSuccess: fetchData,
  });

  const hour = now.getHours();
  const greeting = hour < 12 ? "Good Morning" : hour < 17 ? "Good Afternoon" : "Good Evening";
  // name nabhaye matra fallback
  const fullName = employeeName || "there";
  const firstName = fullName.split(" ")[0];

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* PWA install — employee-only, gated inside component */}
      <PWAInstallBanner variant="banner" />

      {/* header - greeting + avatar (photo preview) */}
      <div className="flex items-center gap-4">
        <Avatar name={firstName} imageUrl={employeeImage} size="md" className="shadow-lg shadow-primary/20 ring-1 ring-secondary/30" />
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-slate-900 truncate">
            {greeting}, <span className="text-primary">{firstName}</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">{formatDateDual(now, calPref)}</p>
        </div>
      </div>

      {/* hero check-in card */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-primary via-primary-hover to-primary-active p-6 text-white shadow-xl border border-white/10">
        {/* decorative glow */}
        <div className="pointer-events-none absolute -top-20 -right-16 h-56 w-56 rounded-full bg-secondary/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 -left-12 h-56 w-56 rounded-full bg-secondary/10 blur-3xl" />

        <div className="relative">
          {/* top row - branch geofence + shift info */}
          <div className="flex items-center justify-between gap-2 mb-5">
            <div className="flex flex-wrap items-center gap-1.5">
              {status.today?.branch && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur text-[11px] font-medium text-secondary border border-white/10">
                  <MapPin size={11} />
                  {status.today.branch.name} · {status.today.branch.geofenceRadius}m zone
                </span>
              )}
              {status.shiftConfig && (
                <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-medium text-white/85 border border-white/10">
                  {status.shiftConfig.shiftName} · {status.shiftConfig.startTime}–{status.shiftConfig.endTime}
                </span>
              )}
            </div>
            <div className="text-right">
              <p className="text-2xl font-bold tabular-nums tracking-tight">
                {now.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
              </p>
              <p className="text-[10px] uppercase tracking-widest text-slate-400">
                {now.toLocaleDateString("en-US", { weekday: "long" })}
              </p>
            </div>
          </div>

          {!status.checkedIn ? (
            todayHoliday ? (
              <>
                <p className="text-sm text-secondary flex items-center gap-1.5 font-semibold">
                  <CalendarDays size={14} /> Today is {todayHoliday.title} — Office closed
                </p>
                <p className="text-xs text-white/60 mt-1">Enjoy your holiday! Check-in is disabled today.</p>
              </>
            ) : (
              <>
                <p className="text-sm text-slate-300">You have not checked in yet</p>
                <div className="mt-4 flex gap-3">
                  <button
                    onClick={() => openConfirm("checkin")}
                    disabled={submitting || qrSubmitting}
                    className="group flex-1 py-4 rounded-2xl bg-secondary text-primary hover:bg-secondary-hover active:scale-[0.98] transition-all font-bold text-base tracking-wide disabled:opacity-60 flex items-center justify-center gap-2 shadow-lg shadow-black/10"
                  >
                    <LogIn size={19} className="transition-transform group-hover:translate-x-0.5" />
                    {submitting ? "Submitting..." : "CHECK IN"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    disabled={submitting || qrSubmitting}
                    aria-label="Scan branch QR to check in"
                    className="shrink-0 px-5 py-4 rounded-2xl bg-white/15 hover:bg-white/25 text-white border border-white/20 active:scale-[0.98] transition-all font-semibold text-sm disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    <QrCode size={18} />
                    <span>{qrSubmitting ? "Scanning..." : "Scan QR"}</span>
                  </button>
                </div>
              </>
            )
          ) : hasOpenSession ? (
            <>
              {/* timeline - checkin -> checkout */}
              <div className="flex items-center gap-3">
                <span className="w-2.5 h-2.5 rounded-full bg-secondary ring-4 ring-secondary/20" />
                <div className="flex-1 border-t border-dashed border-white/20 relative">
                  <span className="absolute left-1/2 -translate-x-1/2 -top-2.5 px-2 py-0.5 rounded-full bg-white/10 text-[10px] text-slate-300 tabular-nums">
                    {liveMinutes != null ? formatWorkingMinutes(liveMinutes) : ""}
                  </span>
                </div>
                <span className="w-2.5 h-2.5 rounded-full bg-white/20" />
              </div>

              <div className="grid grid-cols-2 gap-4 mt-4">
                <div>
                  <p className="text-xs text-secondary flex items-center gap-1">
                    <CheckCircle2 size={12} /> {sessionsList.length > 1 ? `Session #${sessionsList.length} in` : "Checked in"}
                  </p>
                  <p className="text-2xl font-bold mt-1 tabular-nums">
                    {formatTime(activeSession?.checkIn?.time || status.today?.checkIn?.time)}
                  </p>
                  <p className="text-[11px] text-white/60">
                    {status.today?.checkIn?.distance != null ? `${status.today.checkIn.distance}m from office` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-xs text-white/60">Check out</p>
                  <p className="text-2xl font-bold mt-1 text-white/40">--:--</p>
                </div>
              </div>

              {sessionsList.length > 1 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {sessionsList.map((s, idx) => (
                    <span key={idx} className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px] text-white/80 tabular-nums">
                      #{idx + 1}: {formatTime(s.checkIn.time)} – {s.checkOut?.time ? formatTime(s.checkOut.time) : "Active"}
                    </span>
                  ))}
                </div>
              )}

              <div className="mt-5 flex gap-3">
                <button
                  onClick={() => openConfirm("checkout")}
                  disabled={submitting || qrSubmitting}
                  className="group flex-1 py-4 rounded-2xl bg-white text-primary hover:bg-secondary active:scale-[0.98] transition-all font-bold text-base tracking-wide disabled:opacity-60 flex items-center justify-center gap-2 shadow-lg shadow-black/10"
                >
                  <LogOut size={19} className="transition-transform group-hover:translate-x-0.5" />
                  {submitting ? "Submitting..." : "CHECK OUT"}
                </button>
                <button
                  type="button"
                  onClick={() => setScannerOpen(true)}
                  disabled={submitting || qrSubmitting}
                  aria-label="Scan branch QR to check out"
                  className="shrink-0 px-5 py-4 rounded-2xl bg-white/15 hover:bg-white/25 text-white border border-white/20 active:scale-[0.98] transition-all font-semibold text-sm disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  <QrCode size={18} />
                  <span>{qrSubmitting ? "Scanning..." : "Scan QR"}</span>
                </button>
              </div>
            </>
          ) : (
            <>
              {/* day complete / break summary */}
              <p className="text-sm text-secondary flex items-center gap-1.5">
                <CheckCircle2 size={14} /> Session completed — you can check in again after a break
              </p>
              <div className="grid grid-cols-3 gap-3 mt-4">
                <div className="rounded-2xl bg-white/10 border border-white/10 p-3 backdrop-blur">
                  <p className="text-[10px] uppercase tracking-wider text-white/60">First In</p>
                  <p className="text-lg font-bold mt-0.5 tabular-nums">{formatTime(status.today?.checkIn?.time)}</p>
                </div>
                <div className="rounded-2xl bg-white/10 border border-white/10 p-3 backdrop-blur">
                  <p className="text-[10px] uppercase tracking-wider text-white/60">Last Out</p>
                  <p className="text-lg font-bold mt-0.5 tabular-nums">{formatTime(status.today?.checkOut?.time)}</p>
                </div>
                <div className="rounded-2xl bg-white/10 border border-white/10 p-3 backdrop-blur">
                  <p className="text-[10px] uppercase tracking-wider text-white/60">Worked</p>
                  <p className="text-lg font-bold mt-0.5 text-secondary">{formatWorkingMinutes(status.today?.workingMinutes ?? 0)}</p>
                </div>
              </div>
              {status.sessions && status.sessions.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {status.sessions.map((s, idx) => (
                    <span key={idx} className="px-2.5 py-1 rounded-lg bg-white/10 text-[11px] text-white/80 tabular-nums">
                      #{idx + 1}: {formatTime(s.checkIn.time)} – {s.checkOut?.time ? formatTime(s.checkOut.time) : "Active"}
                    </span>
                  ))}
                </div>
              )}
              {!todayHoliday && (
                <div className="mt-4 flex gap-3">
                  <button
                    onClick={() => openConfirm("checkin")}
                    disabled={submitting || qrSubmitting}
                    className="group flex-1 py-3.5 rounded-2xl bg-secondary text-primary hover:bg-secondary-hover active:scale-[0.98] transition-all font-bold text-sm tracking-wide disabled:opacity-60 flex items-center justify-center gap-2 shadow-lg shadow-black/10"
                  >
                    <LogIn size={17} />
                    {submitting ? "Submitting..." : "CHECK IN AGAIN"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setScannerOpen(true)}
                    disabled={submitting || qrSubmitting}
                    aria-label="Scan branch QR to check in again"
                    className="shrink-0 px-4 py-3.5 rounded-2xl bg-white/15 hover:bg-white/25 text-white border border-white/20 active:scale-[0.98] transition-all font-semibold text-sm disabled:opacity-60 flex items-center justify-center gap-2"
                  >
                    <QrCode size={17} />
                    <span>{qrSubmitting ? "Scanning..." : "Scan QR"}</span>
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* today's status pill */}
      {status.today?.status && (
        <div className="rounded-2xl bg-white border border-border p-4 shadow-sm space-y-2">
          <div className="flex items-center gap-2">
            <span className={`w-2 h-2 rounded-full ${["present", "late"].includes(status.today.status) ? "bg-primary" : status.today.status === "half_day" ? "bg-orange-500" : "bg-slate-400"}`} />
            <span className="text-sm text-slate-600">Today's status:</span>
            <span className={`ml-auto px-3 py-1 rounded-full text-xs font-semibold capitalize ${
              ["present", "late"].includes(status.today.status) ? "bg-secondary text-primary" :
              status.today.status === "half_day" ? "bg-orange-100 text-orange-700" : "bg-slate-100 text-slate-700"
            }`}>
              {status.today.status.replace("_", " ")}
            </span>
          </div>
          {status.today.earlyLeaveStatus && status.today.earlyLeaveStatus !== "none" && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
              <span className="text-slate-500 truncate">
                Early leave: {status.today.earlyLeaveReason || "Reason submitted"}
              </span>
              <span className={`px-2 py-0.5 rounded-full font-semibold capitalize ${
                status.today.earlyLeaveStatus === "approved"
                  ? "bg-emerald-50 text-emerald-700"
                  : status.today.earlyLeaveStatus === "rejected"
                    ? "bg-red-50 text-red-700"
                    : "bg-amber-50 text-amber-700"
              }`}>
                {status.today.earlyLeaveStatus === "pending" ? "Pending approval" : status.today.earlyLeaveStatus}
              </span>
            </div>
          )}
        </div>
      )}

      {/* quick actions */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {quickLinks.map(({ to, label, desc, icon: Icon, color }) => (
          <NavLink
            key={to}
            to={to}
            className="group rounded-2xl bg-white border border-border p-4 hover:border-primary/30 hover:shadow-md hover:bg-secondary-muted/30 transition-all"
          >
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center ${colorMap[color]}`}>
              <Icon size={16} />
            </div>
            <p className="mt-3 text-sm font-semibold text-slate-800 flex items-center gap-1">
              {label}
              <ChevronRight size={13} className="text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
            </p>
            <p className="text-[11px] text-slate-400">{desc}</p>
          </NavLink>
        ))}
      </div>

      {/* monthly attendance rate */}
      {rate && (
        <div className="rounded-2xl bg-white border border-border p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <p className="text-sm font-semibold text-slate-800 flex items-center gap-2">
              <TrendingUp size={16} className="text-primary" /> This month
            </p>
            <p className="text-lg font-bold text-primary">{rate.rate}%</p>
          </div>
          <div className="h-2.5 rounded-full bg-secondary-muted overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all duration-700"
              style={{ width: `${Math.min(100, rate.rate)}%` }}
            />
          </div>
          <div className="grid grid-cols-4 gap-2 mt-4 text-center">
            <div className="rounded-xl bg-secondary py-2"><p className="text-base font-bold text-primary">{rate.presentDays}</p><p className="text-[10px] text-primary/70">Present</p></div>
            <div className="rounded-xl bg-amber-50 py-2"><p className="text-base font-bold text-amber-600">{rate.late}</p><p className="text-[10px] text-amber-600/70">Late</p></div>
            <div className="rounded-xl bg-secondary py-2"><p className="text-base font-bold text-primary">{rate.leave}</p><p className="text-[10px] text-primary/70">Leave</p></div>
            <div className="rounded-xl bg-red-50 py-2"><p className="text-base font-bold text-red-500">{rate.absent}</p><p className="text-[10px] text-red-500/70">Absent</p></div>
          </div>
        </div>
      )}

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

      <QrScannerModal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={handleQrScanned}
      />
    </div>
  );
}
