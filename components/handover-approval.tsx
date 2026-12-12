import { decideHandover, setHandoverApprover } from "@/lib/actions/management";
import { ActionForm } from "@/components/action-form";
import { Field, Select, Textarea } from "@/components/ui";

export function HandoverDecisionForm({ handoverId }: { handoverId: string }) {
  return (
    <ActionForm action={decideHandover} submitLabel="Record decision">
      <input type="hidden" name="handoverId" value={handoverId} />
      <Field label="Decision">
        <Select name="decision">
          <option value="approved">Approve handover</option>
          <option value="rejected">Reject handover</option>
        </Select>
      </Field>
      <Field label="Comment">
        <Textarea name="comment" rows={2} />
      </Field>
    </ActionForm>
  );
}

export function HandoverApproverForm({
  handoverId,
  approverId,
  people,
  submitLabel,
}: {
  handoverId: string;
  approverId: string;
  people: { id: string; fullName: string }[];
  submitLabel: string;
}) {
  return (
    <ActionForm action={setHandoverApprover} submitLabel={submitLabel}>
      <input type="hidden" name="handoverId" value={handoverId} />
      <Field label="Approver">
        <Select name="approverId" defaultValue={approverId}>
          <option value="">Any approver</option>
          {people.map((person) => (
            <option key={person.id} value={person.id}>{person.fullName}</option>
          ))}
        </Select>
      </Field>
    </ActionForm>
  );
}
