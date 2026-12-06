"use client";

import { type ReactNode, useEffect, useRef } from "react";
import { ArrowLeft } from "lucide-react";

export default function CrmClientDrawer({ children, error, onClose, saving }: {
  children: ReactNode;
  error: string;
  onClose: () => void;
  saving: boolean;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  return <dialog ref={dialogRef} aria-labelledby="crm-client-drawer-title"
    onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }}
    className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto overscroll-contain border-0 bg-slate-50 p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/45 sm:left-auto sm:max-w-2xl">
    <div className="sticky top-0 z-10 border-b border-slate-200 bg-white px-4 py-3 sm:px-6">
      <button type="button" disabled={saving} onClick={onClose} className="inline-flex min-h-9 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-orange-800 hover:bg-orange-50 disabled:opacity-50">
        <ArrowLeft className="size-4" aria-hidden="true" /> Voltar à lista
      </button>
    </div>
    <div className="p-3 sm:p-5">
      {error && <p role="alert" className="mb-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
      {children}
    </div>
  </dialog>;
}
