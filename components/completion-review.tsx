"use client";

import { unwrap } from "@/lib/safe-action";
import { useState } from "react";
import { reviewCompletion } from "@/lib/actions/reviews";
import { Button, Field, Select, Textarea } from "@/components/ui";

/** Keeps the choice and the comment when a decision is refused, so a mistake never flips Return into Accept. */
export function CompletionReviewForm({ approvalId }: { approvalId: string }) {
  const [decision, setDecision] = useState<"accepted" | "returned">("accepted");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        setError(null);
        if (decision === "returned" && comment.trim().length < 3) {
          setError("Say what needs fixing when you return it.");
          return;
        }
        setBusy(true);
        try {
          const form = new FormData();
          form.set("approvalId", approvalId);
          form.set("decision", decision);
          form.set("comment", comment);
          await unwrap(reviewCompletion(form));
        } catch (err) {
          setError(err instanceof Error ? err.message : "Something went wrong.");
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Decision">
        <Select value={decision} onChange={(event) => setDecision(event.target.value as "accepted" | "returned")}>
          <option value="accepted">Accept as completed</option>
          <option value="returned">Return for changes</option>
        </Select>
      </Field>
      <Field label={decision === "returned" ? "What needs to change" : "Comment (optional)"}>
        <Textarea value={comment} onChange={(event) => setComment(event.target.value)} />
      </Field>
      <Button type="submit" disabled={busy}>{decision === "returned" ? "Return for changes" : "Accept completion"}</Button>
      {error ? <p className="text-sm text-error">{error}</p> : null}
    </form>
  );
}
