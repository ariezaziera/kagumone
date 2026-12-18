"use client";

import { isActionFailure } from "@/lib/safe-action";
import { useState } from "react";
import { Button } from "@/components/ui";

function isNavigationError(error: unknown) {
  if (typeof error !== "object" || error === null || !("digest" in error)) return false;
  const digest = String((error as { digest?: unknown }).digest);
  return digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_NOT_FOUND");
}

export function ActionForm({
  action,
  children,
  submitLabel,
}: {
  action: (form: FormData) => Promise<unknown>;
  children: React.ReactNode;
  submitLabel: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  return (
    <form
      className="space-y-3"
      action={async (form) => {
        setError(null);
        setOk(false);
        try {
          const result = await action(form);
          // State is set again here, after the await: an earlier message must not outlive a later success.
          if (isActionFailure(result)) {
            setOk(false);
            setError(result.error);
            return;
          }
          setError(null);
          setOk(true);
        } catch (err) {
          if (isNavigationError(err)) throw err;
          setOk(false);
          setError(err instanceof Error ? err.message : "Something went wrong.");
        }
      }}
    >
      {children}
      <Button type="submit">{submitLabel}</Button>
      {error ? <p className="text-sm text-error">{error}</p> : null}
      {ok ? <p className="text-sm text-success">Saved.</p> : null}
    </form>
  );
}
