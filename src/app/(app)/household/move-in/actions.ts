"use server";
import { redirect } from "next/navigation";
import { z } from "zod";
import { buildTask, type TaskField } from "@/domain/move-in";
import { istToday } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import { createSupabaseServerClient } from "@/server/supabase/server";

export interface TaskFormState {
  status: "idle" | "error";
  errors?: { field: TaskField; message: string }[];
}

const TaskForm = z.object({
  title: z.string().max(400),
  category: z.string().max(40),
  dueDate: z.string().max(10),
  notes: z.string().max(4000),
});

export async function addTask(
  _prev: TaskFormState,
  form: FormData,
): Promise<TaskFormState> {
  const me = await requireMember();
  const parsed = TaskForm.safeParse({
    title: form.get("title") ?? "",
    category: form.get("category") ?? "",
    dueDate: form.get("dueDate") ?? "",
    notes: form.get("notes") ?? "",
  });
  if (!parsed.success)
    return {
      status: "error",
      errors: [
        {
          field: "form",
          message: "This form couldn't be read. Reload and try again.",
        },
      ],
    };
  const result = buildTask(parsed.data, { today: istToday(new Date()) });
  if (!result.ok) return { status: "error", errors: result.errors };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("save_move_in_task", {
    p_household: me.householdId,
    p_id: null,
    p_title: result.task.title,
    p_category: result.task.category,
    p_due: result.task.dueDate,
    p_notes: result.task.notes,
  });
  if (error) {
    const message = /past/.test(error.message)
      ? "The due date can't be in the past."
      : "We couldn't add that task. Nothing was saved; please try again.";
    return { status: "error", errors: [{ field: "form", message }] };
  }
  redirect("/household/move-in?added=1");
}

const MoveInput = z.object({
  taskId: z.uuid(),
  to: z.enum(["todo", "in_progress", "blocked", "done", "cancelled"]),
});

export async function moveTask(form: FormData): Promise<void> {
  await requireMember();
  const parsed = MoveInput.safeParse({
    taskId: form.get("taskId"),
    to: form.get("to"),
  });
  if (!parsed.success) redirect("/household/move-in?error=form");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("move_move_in_task", {
    p_task: parsed.data.taskId,
    p_to: parsed.data.to,
  });
  if (error) redirect("/household/move-in?error=failed");
  redirect("/household/move-in");
}

const VolunteerInput = z.object({
  taskId: z.uuid(),
  volunteer: z.enum(["1", "0"]),
});

/** You can only put yourself down for a task, or take yourself off it (FSD-ONB-01-AC2). */
export async function volunteer(form: FormData): Promise<void> {
  await requireMember();
  const parsed = VolunteerInput.safeParse({
    taskId: form.get("taskId"),
    volunteer: form.get("volunteer"),
  });
  if (!parsed.success) redirect("/household/move-in?error=form");
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.rpc("volunteer_for_task", {
    p_task: parsed.data.taskId,
    p_volunteer: parsed.data.volunteer === "1",
  });
  if (error)
    redirect(
      `/household/move-in?error=${/already volunteered/.test(error.message) ? "taken" : "failed"}`,
    );
  redirect("/household/move-in");
}
