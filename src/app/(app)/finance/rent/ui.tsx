/** Shared bits for the rent screens. Server-safe (no hooks). */
import {
  formatBp,
  formatPaise,
  PROPOSAL_STATE_LABELS,
  type ProposalTally,
} from "@/domain/finance";

export const inputClass =
  "h-12 w-full rounded-xl border border-line-strong bg-surface-sunken px-4 text-base outline-none focus-visible:ring-2 focus-visible:ring-focus";
export const chipClass =
  "flex min-h-11 cursor-pointer items-center rounded-full border border-line-strong px-4 text-sm font-medium select-none has-[:checked]:border-transparent has-[:checked]:bg-inverse has-[:checked]:text-inverse-ink has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-focus";
export const primaryButton =
  "h-12 rounded-xl bg-accent px-5 font-semibold text-accent-ink disabled:opacity-60";
export const secondaryButton =
  "flex h-12 items-center justify-center rounded-xl border border-line-strong px-5 font-semibold disabled:opacity-60";

export function Loading({ tall = false }: { tall?: boolean }) {
  return (
    <div
      className={`${tall ? "h-96" : "h-48"} shimmer rounded-3xl bg-surface-sunken`}
      aria-label="Loading"
    />
  );
}

export function Banner({
  children,
  tone = "good",
}: {
  children: React.ReactNode;
  tone?: "good" | "warn";
}) {
  return (
    <p
      role="status"
      className={`rounded-2xl p-4 text-sm ${tone === "good" ? "bg-accent-soft" : "bg-warning-soft"}`}
    >
      {children}
    </p>
  );
}

/** Per-resident shares of a plan or charge. Lines are shown in household order, never ranked. */
export function SharesTable({
  lines,
  nameOf,
  roomName,
  meId,
  caption,
}: {
  lines: {
    userId: string;
    roomId?: string | null;
    amountPaise: number;
    bp?: number | null;
  }[];
  nameOf: (id: string) => string;
  roomName?: (id: string) => string;
  meId: string;
  caption: string;
}) {
  const total = lines.reduce((s, l) => s + l.amountPaise, 0);
  const showRoom = !!roomName && lines.some((l) => l.roomId);
  const showBp = lines.some((l) => l.bp != null);
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="text-left text-xs text-muted">
          <th scope="col" className="py-2 font-medium">
            Resident
          </th>
          {showRoom ? (
            <th scope="col" className="py-2 font-medium">
              Room
            </th>
          ) : null}
          {showBp ? (
            <th scope="col" className="py-2 text-right font-medium">
              Share
            </th>
          ) : null}
          <th scope="col" className="py-2 text-right font-medium">
            Amount
          </th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={l.userId} className="border-t border-line">
            <th scope="row" className="py-2 text-left font-normal">
              {nameOf(l.userId)}
              {l.userId === meId ? (
                <span className="text-muted"> (you)</span>
              ) : null}
            </th>
            {showRoom ? (
              <td className="py-2">
                {l.roomId && roomName ? roomName(l.roomId) : "—"}
              </td>
            ) : null}
            {showBp ? (
              <td className="py-2 text-right tabular-nums">
                {l.bp != null ? formatBp(l.bp) : "—"}
              </td>
            ) : null}
            <td className="py-2 text-right tabular-nums">
              {formatPaise(l.amountPaise)}
            </td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="border-t border-line-strong font-semibold">
          <th scope="row" className="py-2 text-left">
            Total
          </th>
          {showRoom ? <td /> : null}
          {showBp ? <td /> : null}
          <td className="py-2 text-right tabular-nums">{formatPaise(total)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

export function TallyLine({
  tally,
  nameOf,
}: {
  tally: ProposalTally;
  nameOf: (id: string) => string;
}) {
  return (
    <p className="text-sm">
      <span className="font-medium">{PROPOSAL_STATE_LABELS[tally.state]}</span>
      {tally.state === "open" ? (
        <span className="text-muted">
          {" "}
          · {tally.approvals} of {tally.required} agreed · waiting for{" "}
          {tally.waitingFor.map(nameOf).join(", ")}
        </span>
      ) : null}
    </p>
  );
}
