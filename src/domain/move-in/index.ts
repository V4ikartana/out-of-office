/**
 * Move-in checklist (FSD §4.4, BR-ONB-01). Pure. Progress is household-level only, never per
 * person (BR-GOV-03): nobody is ranked by how many tasks they took.
 */
import { CARD_NUMBER_MESSAGE, containsCardNumber } from "@/lib/sensitive";
import { isIsoDate } from "@/lib/dates";

export const MOVE_IN_CATEGORIES = [
  {
    category: "deposit_token_brokerage",
    label: "Token, deposit and brokerage",
  },
  { category: "lease", label: "Lease" },
  { category: "rooms", label: "Rooms" },
  { category: "furniture", label: "Furniture" },
  { category: "moving", label: "Moving" },
  { category: "wifi", label: "Wi-Fi" },
  { category: "utilities", label: "Utilities" },
  { category: "staff", label: "Staff" },
  { category: "supplies", label: "Supplies" },
  { category: "contacts", label: "Contacts" },
  { category: "rules", label: "House rules" },
  { category: "other", label: "Other" },
] as const;
export type MoveInCategory = (typeof MOVE_IN_CATEGORIES)[number]["category"];

export function moveInCategoryLabel(category: string): string {
  return (
    MOVE_IN_CATEGORIES.find((c) => c.category === category)?.label ?? "Other"
  );
}

/**
 * Generic starter tasks, created once when a household becomes active (no amounts, names or dates).
 * Kept identical to the template in migration 0008; a DB test compares them.
 */
export const MOVE_IN_TEMPLATE: { category: MoveInCategory; title: string }[] = [
  {
    category: "deposit_token_brokerage",
    title: "Agree how the token, deposit and brokerage are split",
  },
  {
    category: "deposit_token_brokerage",
    title: "Record the token and deposit payments as expenses",
  },
  { category: "lease", title: "Read the lease together before signing" },
  { category: "lease", title: "Keep a copy of the signed lease" },
  { category: "rooms", title: "Decide who takes which room" },
  { category: "furniture", title: "List the furniture and appliances we need" },
  { category: "moving", title: "Book movers or a vehicle" },
  { category: "wifi", title: "Choose a Wi-Fi plan and book installation" },
  {
    category: "utilities",
    title: "Set up electricity, water and gas accounts",
  },
  { category: "staff", title: "Decide whether we need a cook or cleaner" },
  { category: "supplies", title: "Buy first-week supplies" },
  {
    category: "contacts",
    title: "Save the landlord, society and emergency contacts",
  },
  { category: "rules", title: "Agree the first house rules" },
];

export type TaskStatus =
  "todo" | "in_progress" | "blocked" | "done" | "cancelled";

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "To do",
  in_progress: "In progress",
  blocked: "Blocked",
  done: "Done",
  cancelled: "Cancelled",
};

/** FSD §4.4: todo → in_progress → done; todo|in_progress → blocked → in_progress; non-done → cancelled; done → in_progress. */
export function canMoveTask(from: TaskStatus, to: TaskStatus): boolean {
  switch (from) {
    case "todo":
      return to === "in_progress" || to === "blocked" || to === "cancelled";
    case "in_progress":
      return to === "done" || to === "blocked" || to === "cancelled";
    case "blocked":
      return to === "in_progress" || to === "cancelled";
    case "done":
      return to === "in_progress";
    case "cancelled":
      return false;
  }
}

/** The moves a button row offers from each state. */
export function nextTaskMoves(from: TaskStatus): TaskStatus[] {
  return (
    ["in_progress", "done", "blocked", "cancelled"] as TaskStatus[]
  ).filter((to) => canMoveTask(from, to));
}

export interface TaskInput {
  title: string;
  category: string;
  dueDate: string;
  notes: string;
}
export type TaskField = "title" | "category" | "dueDate" | "notes" | "form";
export type TaskResult =
  | {
      ok: true;
      task: {
        title: string;
        category: MoveInCategory;
        dueDate: string | null;
        notes: string | null;
      };
    }
  | { ok: false; errors: { field: TaskField; message: string }[] };

/** `previousDueDate` lets an existing past date stay when editing other fields. */
export function buildTask(
  input: TaskInput,
  ctx: { today: string; previousDueDate?: string | null },
): TaskResult {
  const errors: { field: TaskField; message: string }[] = [];
  const title = input.title.trim().replace(/\s+/g, " ");
  if (title.length < 3)
    errors.push({
      field: "title",
      message: "Describe the task in a few words.",
    });
  else if (title.length > 120)
    errors.push({
      field: "title",
      message: "Keep the title under 120 characters.",
    });
  const category =
    MOVE_IN_CATEGORIES.find((c) => c.category === input.category)?.category ??
    null;
  if (!category) errors.push({ field: "category", message: "Choose an area." });
  let dueDate: string | null = null;
  const d = input.dueDate.trim();
  if (d) {
    if (!isIsoDate(d))
      errors.push({ field: "dueDate", message: "Enter a valid date." });
    else if (d < ctx.today && d !== ctx.previousDueDate)
      errors.push({
        field: "dueDate",
        message: "The due date can't be in the past.",
      });
    else dueDate = d;
  }
  const notes = input.notes.trim();
  if (notes.length > 2000)
    errors.push({
      field: "notes",
      message: "Keep notes under 2,000 characters.",
    });
  for (const [field, text] of [
    ["title", title],
    ["notes", notes],
  ] as const) {
    if (containsCardNumber(text))
      errors.push({ field, message: CARD_NUMBER_MESSAGE });
  }
  if (errors.length || !category) return { ok: false, errors };
  return { ok: true, task: { title, category, dueDate, notes: notes || null } };
}

export interface ProgressTask {
  category: string;
  status: TaskStatus;
}

/** Done / total per area, cancelled tasks left out. Household-level only. */
export function moveInProgress(
  tasks: readonly ProgressTask[],
): { category: MoveInCategory; label: string; done: number; total: number }[] {
  return MOVE_IN_CATEGORIES.map((c) => {
    const inArea = tasks.filter(
      (t) => t.category === c.category && t.status !== "cancelled",
    );
    return {
      category: c.category,
      label: c.label,
      done: inArea.filter((t) => t.status === "done").length,
      total: inArea.length,
    };
  }).filter((p) => p.total > 0);
}

/** Overdue unowned tasks show as "Needs a volunteer" for everyone, with no push (FSD §4.4). */
export function needsVolunteer(
  task: { ownerId: string | null; dueDate: string | null; status: TaskStatus },
  today: string,
): boolean {
  return (
    !task.ownerId &&
    task.status !== "done" &&
    task.status !== "cancelled" &&
    !!task.dueDate &&
    task.dueDate < today
  );
}
