"use client";
import { formKey } from "@/lib/form-key";

import Link from "next/link";
import { useActionState, useState } from "react";
import { ROOM_FEATURES, buildRoom } from "@/domain/finance";
import {
  archiveRoom,
  saveRoom,
  type RoomState,
  type SimpleState,
} from "../actions";
import { chipClass, inputClass, primaryButton } from "../ui";

export interface RoomFormValues {
  roomId: string;
  name: string;
  features: string[];
  featureNote: string;
  area: string;
  notes: string;
}

export function RoomForm({
  initial,
  otherNames,
}: {
  initial: RoomFormValues;
  otherNames: string[];
}) {
  const [state, action, pending] = useActionState<RoomState, FormData>(
    saveRoom,
    { status: "idle" },
  );
  const [v, setV] = useState(initial);
  const [attempted, setAttempted] = useState(false);
  const result = buildRoom(v, { otherNames });
  const serverErrors = state.status === "error" ? (state.errors ?? []) : [];
  const errors = attempted
    ? [...(result.ok ? [] : result.errors), ...serverErrors]
    : serverErrors;
  const errorsFor = (field: string) =>
    errors
      .filter((e) => e.field === field)
      .map((e) => (
        <span key={e.message} role="alert" className="text-sm text-negative">
          {e.message}
        </span>
      ));
  const editing = !!initial.roomId;

  return (
    <form
      key={formKey(state)} action={action}
      onSubmit={(e) => {
        setAttempted(true);
        if (!result.ok) e.preventDefault();
      }}
      noValidate
      className="flex flex-col gap-5 card rounded-3xl p-5"
    >
      <h2 className="font-semibold">
        {editing ? `Edit ${initial.name}` : "Add a room"}
      </h2>
      <input type="hidden" name="roomId" value={v.roomId} />
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Name</span>
        <input
          name="name"
          value={v.name}
          onChange={(e) => setV({ ...v, name: e.target.value })}
          maxLength={60}
          className={inputClass}
          placeholder="e.g. Room by the stairs"
        />
        {errorsFor("name")}
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-2 text-sm font-medium">
          Features (optional)
        </legend>
        <div className="flex flex-wrap gap-2">
          {ROOM_FEATURES.map((f) => (
            <label key={f.feature} className={chipClass}>
              <input
                type="checkbox"
                name="features"
                value={f.feature}
                className="sr-only"
                checked={v.features.includes(f.feature)}
                onChange={(e) =>
                  setV({
                    ...v,
                    features: e.target.checked
                      ? [...v.features, f.feature]
                      : v.features.filter((x) => x !== f.feature),
                  })
                }
              />
              {f.label}
            </label>
          ))}
        </div>
        {errorsFor("features")}
      </fieldset>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">
          Anything else about it (optional)
        </span>
        <input
          name="featureNote"
          value={v.featureNote}
          onChange={(e) => setV({ ...v, featureNote: e.target.value })}
          maxLength={500}
          className={inputClass}
          placeholder="e.g. gets the afternoon sun"
        />
        {errorsFor("featureNote")}
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Area in sq ft (optional)</span>
        <input
          name="area"
          value={v.area}
          onChange={(e) => setV({ ...v, area: e.target.value })}
          inputMode="numeric"
          className={inputClass}
        />
        {errorsFor("area")}
      </label>
      <label className="flex flex-col gap-2">
        <span className="text-sm font-medium">Notes (optional)</span>
        <textarea
          name="notes"
          value={v.notes}
          onChange={(e) => setV({ ...v, notes: e.target.value })}
          maxLength={1000}
          rows={3}
          className={`${inputClass} h-auto py-3`}
        />
        {errorsFor("notes")}
      </label>
      <p className="text-xs text-muted">
        Room details are for reference. Changing them doesn&apos;t change
        anyone&apos;s rent; only an agreed rent plan does.
      </p>
      {errorsFor("form")}
      <div className="flex flex-col gap-3">
        <button type="submit" disabled={pending} className={primaryButton}>
          {pending ? "Saving…" : editing ? "Save changes" : "Add room"}
        </button>
        {editing ? (
          <Link
            href="/finance/rent/rooms"
            className="flex min-h-11 items-center justify-center text-sm text-muted underline"
          >
            Cancel
          </Link>
        ) : null}
      </div>
    </form>
  );
}

export function ArchiveRoomButton({ roomId }: { roomId: string }) {
  const [state, action, pending] = useActionState<SimpleState, FormData>(
    archiveRoom,
    { status: "idle" },
  );
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button
        type="button"
        className="min-h-11 text-sm text-muted underline"
        onClick={() => setConfirming(true)}
      >
        Archive
      </button>
    );
  }
  return (
    <form key={formKey(state)} action={action} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="roomId" value={roomId} />
      <span className="text-sm">
        Archive this room? Old rent plans keep their record of it.
      </span>
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 text-sm font-semibold underline"
      >
        {pending ? "Archiving…" : "Yes, archive"}
      </button>
      <button
        type="button"
        className="min-h-11 text-sm text-muted underline"
        onClick={() => setConfirming(false)}
      >
        Keep it
      </button>
      {state.status === "error" ? (
        <span role="alert" className="w-full text-sm text-negative">
          {state.message}
        </span>
      ) : null}
    </form>
  );
}
