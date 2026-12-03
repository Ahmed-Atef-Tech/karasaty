import { useEffect, useState } from "react";
import { getStatus, requestSync, subscribe, type SyncStatus } from "./sync";

export const LABELS: Record<SyncStatus, string> = {
  idle: "متزامن",
  syncing: "بيزامن…",
  offline: "أوفلاين، محفوظ على الجهاز",
  auth: "محتاج تسجيل دخول",
  error: "خطأ في المزامنة",
  local: "على الجهاز بس",
};

export function useSyncStatus() {
  const [s, setS] = useState(getStatus());
  useEffect(
    () =>
      subscribe((e) => {
        if (e.type === "status") setS({ status: e.status, message: e.message ?? "" });
      }),
    [],
  );
  return s;
}

/** A visible strip for sync errors — the badge's tooltip is too easy to miss. */
export function SyncNotice() {
  const { status, message } = useSyncStatus();
  const [dismissed, setDismissed] = useState("");
  if (status !== "error" || !message || dismissed === message) return null;
  return (
    <div className="sync-notice" role="alert">
      <span>{message}</span>
      <button type="button" aria-label="إخفاء" onClick={() => setDismissed(message)}>
        ×
      </button>
    </div>
  );
}

export function SyncBadge({ compact = false }: { compact?: boolean }) {
  const { status, message } = useSyncStatus();
  return (
    <button
      type="button"
      className={`sync-badge sync-${status}`}
      title={message || LABELS[status]}
      onClick={() => void requestSync()}
    >
      <span className="dot" aria-hidden />
      {!compact && <span>{LABELS[status]}</span>}
      {compact && <span className="sr-only">{LABELS[status]}</span>}
    </button>
  );
}
