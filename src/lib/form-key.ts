/**
 * React 19 resets a form after its action finishes. Controlled checkboxes, radios and selects don't recover
 * from that reset: the screen goes back to the defaults while the component's state (and what gets saved)
 * doesn't. Keying the <form> by the latest action result rebuilds it from that state instead (D-080).
 * Each result object gets its own small number; the initial state keeps 0.
 */
const ids = new WeakMap<object, number>();
let next = 0;

export function formKey(state: unknown): number {
  if (!state || typeof state !== "object") return 0;
  let id = ids.get(state);
  if (id === undefined) {
    id = ++next;
    ids.set(state, id);
  }
  return id;
}
