import { Suspense } from "react";
import { PageHeader } from "@/components/shell/page";
import {
  MOVE_IN_CATEGORIES,
  TASK_STATUS_LABELS,
  moveInProgress,
  needsVolunteer,
  nextTaskMoves,
  type TaskStatus,
} from "@/domain/move-in";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { householdResidents } from "@/server/finance/queries";
import { moveInTasks, type MoveInTask } from "@/server/household/queries";
import { moveTask, volunteer } from "./actions";
import { AddTaskForm } from "./task-form";

export const metadata = { title: "Move-in checklist" };

const ERRORS: Record<string, string> = {
  taken: "Someone else volunteered for that one first.",
  failed: "That didn't work. Nothing changed; reload and try again.",
  form: "That didn't work. Reload and try again.",
};

const MOVE_LABELS: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "Start",
  blocked: "Blocked",
  done: "Done",
  cancelled: "Cancel",
};

export default function MoveInPage({
  searchParams,
}: PageProps<"/household/move-in">) {
  return (
    <>
      <PageHeader label={{ plain: "Move-in checklist", fun: "Onboarding" }}>
        <p className="text-muted">
          Everything to sort out when moving in. Anyone can pick up a task;
          nobody gets assigned one, and nobody is scored.
        </p>
      </PageHeader>
      <Suspense
        fallback={
          <div
            className="h-96 shimmer rounded-3xl bg-surface-sunken"
            aria-label="Loading"
          />
        }
      >
        <Checklist searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Checklist({
  searchParams,
}: {
  searchParams: PageProps<"/household/move-in">["searchParams"];
}) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const today = istToday(new Date());
  const [tasks, residents] = await Promise.all([
    moveInTasks(me.householdId),
    householdResidents(me.householdId),
  ]);
  const nameOf = (id: string) =>
    id === me.userId
      ? "You"
      : (residents.find((r) => r.userId === id)?.displayName ??
        "Former resident");
  const progress = moveInProgress(tasks);
  const done = progress.reduce((s, p) => s + p.done, 0);
  const total = progress.reduce((s, p) => s + p.total, 0);
  const error =
    typeof query.error === "string" ? ERRORS[query.error] : undefined;

  return (
    <>
      {error ? (
        <p role="alert" className="rounded-2xl bg-warning-soft p-4 text-sm">
          {error}
        </p>
      ) : null}
      {query.added ? (
        <p role="status" className="rounded-2xl bg-accent-soft p-4 text-sm">
          Task added.
        </p>
      ) : null}
      <section
        aria-labelledby="progress-title"
        className="card rounded-3xl p-4"
      >
        <h2 id="progress-title" className="font-semibold">
          {done} of {total} done
        </h2>
        <progress
          value={done}
          max={Math.max(total, 1)}
          className="mt-2 h-2 w-full accent-accent"
          aria-label="Household progress"
        />
      </section>
      <AddTaskForm today={today} />
      {MOVE_IN_CATEGORIES.map((c) => {
        const inArea = tasks.filter((t) => t.category === c.category);
        if (!inArea.length) return null;
        const p = progress.find((x) => x.category === c.category);
        return (
          <section
            key={c.category}
            aria-labelledby={`area-${c.category}`}
            className="flex flex-col gap-2"
          >
            <h2
              id={`area-${c.category}`}
              className="flex items-baseline justify-between font-semibold"
            >
              <span>{c.label}</span>
              {p ? (
                <span className="text-xs font-normal text-muted">
                  {p.done}/{p.total}
                </span>
              ) : null}
            </h2>
            <ul className="flex flex-col gap-2">
              {inArea.map((t) => (
                <TaskRow
                  key={t.id}
                  task={t}
                  meId={me.userId}
                  today={today}
                  nameOf={nameOf}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

function TaskRow({
  task,
  meId,
  today,
  nameOf,
}: {
  task: MoveInTask;
  meId: string;
  today: string;
  nameOf: (id: string) => string;
}) {
  const closed = task.status === "done" || task.status === "cancelled";
  return (
    <li
      className={`flex flex-col gap-2 rounded-2xl p-3 ${closed ? "bg-surface-sunken" : "bg-surface"}`}
    >
      <span className={task.status === "done" ? "line-through" : ""}>
        {task.title}
      </span>
      <span className="flex flex-wrap gap-x-2 text-xs text-muted">
        <span>{TASK_STATUS_LABELS[task.status]}</span>
        {task.ownerId ? (
          <span>· {nameOf(task.ownerId)} volunteered</span>
        ) : null}
        {task.dueDate ? <span>· due {task.dueDate}</span> : null}
        {needsVolunteer(task, today) ? (
          <span className="font-semibold text-warning">
            · Needs a volunteer
          </span>
        ) : null}
      </span>
      {task.notes ? (
        <span className="text-sm text-muted">{task.notes}</span>
      ) : null}
      <span className="flex flex-wrap gap-2">
        {!closed && !task.ownerId ? (
          <VolunteerButton task={task} on label="I'll do it" />
        ) : null}
        {task.ownerId === meId && !closed ? (
          <VolunteerButton task={task} on={false} label="Step back" />
        ) : null}
        {nextTaskMoves(task.status).map((to) => (
          <form key={to} action={moveTask}>
            <input type="hidden" name="taskId" value={task.id} />
            <input type="hidden" name="to" value={to} />
            <button
              type="submit"
              aria-label={`${to === "in_progress" && task.status === "done" ? "Reopen" : MOVE_LABELS[to]}: ${task.title}`}
              className={`min-h-11 rounded-full px-4 text-sm ${to === "done" ? "bg-inverse font-semibold text-inverse-ink" : to === "cancelled" ? "text-muted underline" : "border border-line-strong"}`}
            >
              {to === "in_progress" && task.status === "done"
                ? "Reopen"
                : to === "in_progress" && task.status === "blocked"
                  ? "Unblock"
                  : MOVE_LABELS[to]}
            </button>
          </form>
        ))}
      </span>
    </li>
  );
}

function VolunteerButton({
  task,
  on,
  label,
}: {
  task: MoveInTask;
  on: boolean;
  label: string;
}) {
  return (
    <form action={volunteer}>
      <input type="hidden" name="taskId" value={task.id} />
      <input type="hidden" name="volunteer" value={on ? "1" : "0"} />
      <button
        type="submit"
        aria-label={`${label}: ${task.title}`}
        className="min-h-11 rounded-full border border-line-strong px-4 text-sm"
      >
        {label}
      </button>
    </form>
  );
}
