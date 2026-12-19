import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import axiosInstance from "../../config/ApiClient";
import { getErrorMessage } from "../getErrorMessage";
import { useGps } from "./useGps";

interface UseQrAttendanceOptions {
  /** Whether the current user role is allowed to mark attendance via QR scan (employee / manager). */
  enabled?: boolean;
  /** Callback to refresh attendance status after a successful QR check-in/out. */
  onSuccess?: () => void;
}

/**
 * Shared hook for QR + GPS attendance on Employee and Manager dashboards.
 * Handles both native camera URL scans (`?qr=<token>`) and in-app QrScannerModal scans.
 */
export function useQrAttendance({ enabled = true, onSuccess }: UseQrAttendanceOptions) {
  const [searchParams, setSearchParams] = useSearchParams();
  const gps = useGps();
  const [scannerOpen, setScannerOpen] = useState(false);
  const [qrSubmitting, setQrSubmitting] = useState(false);
  const handledTokenRef = useRef<string | null>(null);

  const submitQrScan = useCallback(
    async (qrToken: string) => {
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
        })) as unknown as {
          message?: string;
          data?: { action?: "check_in" | "check_out"; record?: { status?: string } };
        };

        toast.dismiss(toastId);
        if (res?.data?.action === "check_out" && res?.data?.record?.status === "absent") {
          toast.error("Checked out via QR, but minimum working minutes not completed - marked absent.");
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

  // Auto-trigger when opened via native phone camera link `/scan?qr=...`
  useEffect(() => {
    if (!enabled) return;
    const qrToken = (searchParams.get("qr") || "").trim();
    if (!qrToken || handledTokenRef.current === qrToken) return;

    handledTokenRef.current = qrToken;
    const next = new URLSearchParams(searchParams);
    next.delete("qr");
    setSearchParams(next, { replace: true });

    void submitQrScan(qrToken);
  }, [enabled, searchParams, setSearchParams, submitQrScan]);

  const handleQrScanned = useCallback(
    (qrToken: string) => {
      setScannerOpen(false);
      void submitQrScan(qrToken);
    },
    [submitQrScan],
  );

  return {
    scannerOpen,
    setScannerOpen,
    qrSubmitting,
    handleQrScanned,
  };
}
