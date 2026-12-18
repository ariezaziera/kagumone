"use client";

import { unwrap } from "@/lib/safe-action";
import { useState } from "react";
import { saveWeeklyReport } from "@/lib/actions/weekly";
import { Button, Field, Textarea } from "@/components/ui";

type Values = { accomplishments: string; nextPlans: string; blockers: string; notes: string };

/** Keeps what was typed when a save is refused. Draft saves quietly; submit checks the two required parts. */
export function WeeklyReportForm({ week, initial, submitted }: { week: string; initial: Values; submitted: boolean }) {
  const [values, setValues] = useState<Values>(initial);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof Values) => (event: React.ChangeEvent<HTMLTextAreaElement>) => setValues({ ...values, [key]: event.target.value });

  async function send(intent: "draft" | "submit") {
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      const form = new FormData();
      form.set("week", week);
      form.set("intent", intent);
      for (const [key, value] of Object.entries(values)) form.set(key, value);
      await unwrap(saveWeeklyReport(form));
      setMessage(intent === "submit" ? "Submitted. You can still edit it until it is reviewed." : "Draft saved. Only you can see it.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-3" onSubmit={(event) => event.preventDefault()}>
      <Field label="What was done this week">
        <Textarea value={values.accomplishments} onChange={set("accomplishments")} rows={5} />
      </Field>
      <Field label="What is planned for next week">
        <Textarea value={values.nextPlans} onChange={set("nextPlans")} rows={4} />
      </Field>
      <Field label="Blockers or problems (optional)">
        <Textarea value={values.blockers} onChange={set("blockers")} rows={3} />
      </Field>
      <Field label="Anything else (optional)">
        <Textarea value={values.notes} onChange={set("notes")} rows={2} />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={busy} onClick={() => send("submit")}>{submitted ? "Save changes" : "Submit report"}</Button>
        {!submitted ? <Button type="button" variant="secondary" disabled={busy} onClick={() => send("draft")}>Save draft</Button> : null}
      </div>
      {error ? <p className="text-sm text-error">{error}</p> : null}
      {message ? <p className="text-sm text-success">{message}</p> : null}
    </form>
  );
}
