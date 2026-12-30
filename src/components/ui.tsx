"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import type { Result } from "@/app/actions";

export const OFFLINE = "Could not reach the server. Check your connection and try again.";

/** Runs a server action, tracking whether it is busy and what went wrong. */
export function useAction() {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  function run<T>(call: () => Promise<Result<T>>, onDone?: (data: T) => void) {
    setError(null);
    start(async () => {
      const result = await call().catch(() => ({ ok: false as const, error: OFFLINE }));
      if (result.ok) onDone?.(result.data);
      else setError(result.error);
    });
  }
  return { run, pending, error, setError };
}

export function ErrorText({ children }: { children: React.ReactNode }) {
  return children ? (
    <p role="alert" className="text-sm text-danger">
      {children}
    </p>
  ) : null;
}

export function Dialog({
  title,
  open,
  onClose,
  children,
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!open) return ref.current?.close();
    ref.current?.showModal();
    // React's autoFocus runs before the dialog is visible, so it has no effect here.
    ref.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      aria-label={title}
      className="m-0 h-dvh max-h-none w-full max-w-none bg-bg text-ink sm:m-auto sm:h-fit sm:max-h-[90dvh] sm:max-w-xl sm:rounded-2xl sm:border"
    >
      {open && (
        <>
          <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-bg px-5 py-3">
            <h2 className="font-semibold">{title}</h2>
            <button type="button" className="btn btn-ghost -mr-2 px-2" onClick={onClose} aria-label="Close">
              <X className="size-5" />
            </button>
          </div>
          <div className="p-5">{children}</div>
        </>
      )}
    </dialog>
  );
}

/** Asks once more before something that cannot be undone. */
export function ConfirmButton({
  label,
  question,
  confirmLabel,
  className = "btn btn-danger",
  action,
  onDone,
}: {
  label: React.ReactNode;
  question: string;
  confirmLabel: string;
  className?: string;
  action: () => Promise<Result<unknown>>;
  onDone?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { run, pending, error } = useAction();
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {label}
      </button>
      <Dialog title={confirmLabel} open={open} onClose={() => setOpen(false)}>
        <p className="text-[15px]">{question}</p>
        <div className="mt-5 flex items-center justify-end gap-2">
          <ErrorText>{error}</ErrorText>
          <button type="button" className="btn btn-quiet" onClick={() => setOpen(false)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={pending}
            onClick={() =>
              run(action, () => {
                setOpen(false);
                onDone?.();
              })
            }
          >
            {confirmLabel}
          </button>
        </div>
      </Dialog>
    </>
  );
}

/** Picks up teammates' changes when you come back to the tab, without constant polling. */
export function RefreshOnFocus() {
  const router = useRouter();
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [router]);
  return null;
}
