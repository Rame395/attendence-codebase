import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import axiosInstance from "../../config/ApiClient";
import { getErrorMessage } from "../getErrorMessage";
import { useGps } from "./useGps";

interface EarlyCheckoutInfo {
  hasOpenSession: boolean;
  projectedMinutes: number;
  halfDayMinimumMinutes: number;
  shiftName?: string;
}

interface UseQrAttendanceOptions {
  /** Whether the current user role is allowed to mark attendance via QR scan (employee / manager). */
  enabled?: boolean;
  /** Wait until today's status is fetched before handling URL `?qr=` params. */
  statusLoaded?: boolean;
  /** Optional shift & worked-time context to prompt for early check-out reason before submitting QR check-out. */
  earlyCheckoutInfo?: EarlyCheckoutInfo | null;
  /** Callback to refresh attendance status after a successful QR check-in/out. */
  onSuccess?: () => void;
}

/**
 * Shared hook for QR + GPS attendance on Employee and Manager dashboards.
 * Handles both native camera URL scans (`?qr=<token>`) and in-app QrScannerModal scans.
 */
export function useQrAttendance({
  enabled = true,
  statusLoaded = true,
  earlyCheckoutInfo,
  onSuccess,
}: UseQrAttendanceOptions) {
  const [searchParams, setSearchParams] = useSearchParams();
  const gps = useGps();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [qrSubmitting, setQrSubmitting] = useState(false);
  const [pendingEarlyQrToken, setPendingEarlyQrToken] = useState<string | null>(null);
  const [pendingQrConfirm, setPendingQrConfirm] = useState<{
    token: string;
    mode: "check_in" | "check_out";
  } | null>(null);
  const handledTokenRef = useRef<string | null>(null);
  const earlyInfoRef = useRef<EarlyCheckoutInfo | null | undefined>(earlyCheckoutInfo);
  earlyInfoRef.current = earlyCheckoutInfo;

  const executeQrScan = useCallback(
    async (qrToken: string, reason?: string) => {
      const token = qrToken.trim();
      if (!token || qrSubmitting) return;

      const toastId = toast.loading("Verifying GPS location for QR attendance...");
      try {
        setQrSubmitting(true);
        const location = await gps.getLocation();
        const res = (await axiosInstance.post("/attendance/qr-scan", {
          qrToken: token,
          latitude: location.latitude,
          longitude: location.longitude,
          accuracy: location.accuracy,
          ...(reason ? { reason } : {}),
        })) as unknown as {
          message?: string;
          data?: { action?: "check_in" | "check_out"; record?: { status?: string; earlyLeaveStatus?: string } };
        };

        toast.dismiss(toastId);
        const recStatus = res?.data?.record?.status;
        if (res?.data?.action === "check_out" && recStatus === "absent") {
          toast.info(
            res?.data?.record?.earlyLeaveStatus === "pending"
              ? "Checked out early via QR. Reason submitted for Admin/Manager approval."
              : "Checked out early via QR — marked absent unless approved.",
          );
        } else if (res?.data?.action === "check_out" && recStatus === "half_day") {
          toast.success("Checked out via QR — marked Half Day.");
        } else {
          toast.success(res?.message || "QR attendance recorded!");
        }
        onSuccess?.();
      } catch (err: any) {
        toast.dismiss(toastId);
        toast.error(getErrorMessage(err, err?.message || "QR attendance failed"));
      } finally {
        setQrSubmitting(false);
      }
    },
    [gps, onSuccess, qrSubmitting],
  );

  const submitQrScan = useCallback(
    async (qrToken: string, requireConfirm = false) => {
      const token = qrToken.trim();
      if (!token || qrSubmitting) return;

      const info = earlyInfoRef.current;
      if (info?.hasOpenSession && info.projectedMinutes < info.halfDayMinimumMinutes) {
        setPendingEarlyQrToken(token);
        return;
      }

      if (requireConfirm) {
        setPendingQrConfirm({
          token,
          mode: info?.hasOpenSession ? "check_out" : "check_in",
        });
        return;
      }

      await executeQrScan(token);
    },
    [executeQrScan, qrSubmitting],
  );

  const submitEarlyQrCheckout = useCallback(
    async (reason?: string) => {
      const token = pendingEarlyQrToken;
      setPendingEarlyQrToken(null);
      if (!token) return;
      await executeQrScan(token, reason);
    },
    [executeQrScan, pendingEarlyQrToken],
  );

  const cancelEarlyQrCheckout = useCallback(() => {
    setPendingEarlyQrToken(null);
  }, []);

  const confirmPendingQr = useCallback(async () => {
    const pending = pendingQrConfirm;
    setPendingQrConfirm(null);
    if (!pending) return;
    await executeQrScan(pending.token);
  }, [executeQrScan, pendingQrConfirm]);

  const cancelPendingQr = useCallback(() => {
    setPendingQrConfirm(null);
  }, []);

  // Require confirmation when opened via `/scan?qr=...` URL so reopening a stale tab never silently checks out
  useEffect(() => {
    if (!enabled || !statusLoaded) return;
    const qrToken = (searchParams.get("qr") || "").trim();
    if (!qrToken || handledTokenRef.current === qrToken) return;

    handledTokenRef.current = qrToken;
    const next = new URLSearchParams(searchParams);
    next.delete("qr");
    setSearchParams(next, { replace: true });

    void submitQrScan(qrToken, true);
  }, [enabled, statusLoaded, searchParams, setSearchParams, submitQrScan]);

  const handleQrScanned = useCallback(
    (qrToken: string) => {
      setScannerOpen(false);
      void submitQrScan(qrToken, false);
    },
    [submitQrScan],
  );

  return {
    scannerOpen,
    setScannerOpen,
    qrSubmitting,
    handleQrScanned,
    earlyReasonModalOpen: Boolean(pendingEarlyQrToken),
    submitEarlyQrCheckout,
    cancelEarlyQrCheckout,
    pendingQrConfirm,
    confirmPendingQr,
    cancelPendingQr,
  };
}
