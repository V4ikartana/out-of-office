import { CONTACT_KINDS, contactKindLabel, type ContactKind } from "@/domain/repairs";
import { requireMember } from "@/server/auth";
import { householdContacts, type Contact } from "@/server/household/repairs";
import { Banner, chipClass, inputClass, primaryButton, secondaryButton } from "@/app/(app)/finance/rent/ui";
import { archiveContact, saveContact } from "./actions";
import { InView } from "./in-view";

const ERRORS: Record<string, string> = {
  name: "Give the contact a name, up to 60 characters, with no ID numbers.",
  kind: "Choose what kind of contact it is.",
  phone: "Enter a phone number, like +91 98765 43210 or 1906. For a landline, include the area code: 020 2612 3456.",
  note: "Keep the note under 200 characters, with no ID or card numbers.",
  failed: "That didn't save. Please try again.",
};

type Back = "/household/emergency" | "/household/vault/contacts";

function Fields({ c, prefix }: { c?: Contact; prefix: string }) {
  return (
    <>
      <label className="flex flex-col gap-1 text-sm">
        Name
        <input name="name" required maxLength={60} defaultValue={c?.name} className={inputClass} placeholder="Building security" />
      </label>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm">Kind</legend>
        <div className="flex flex-wrap gap-2">
          {CONTACT_KINDS.map((k, i) => (
            <label key={k.kind} className={chipClass}>
              <input
                type="radio"
                name="kind"
                value={k.kind}
                defaultChecked={c ? c.kind === (k.kind as ContactKind) : i === 0}
                className="sr-only"
                id={`${prefix}-${k.kind}`}
              />
              {k.label}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="flex flex-col gap-1 text-sm">
        Phone
        <input name="phone" required inputMode="tel" maxLength={20} defaultValue={c?.phone} className={inputClass} placeholder="+91 98765 43210" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Note (optional)
        <input name="note" maxLength={200} defaultValue={c?.note ?? ""} className={inputClass} placeholder="Front gate, 24 hours" />
      </label>
    </>
  );
}

/**
 * The household's own contacts: tap to call, add, remove (archived, so old repairs keep the link) and,
 * where `editable`, change. Shown on the emergency page and in the vault's Contacts screen.
 */
export async function ContactsSection({ sp, back, editable = false }: { sp: Record<string, string | string[] | undefined>; back: Back; editable?: boolean }) {
  const me = await requireMember();
  const error = typeof sp.error === "string" ? ERRORS[sp.error] : undefined;
  const contacts = (await householdContacts(me.householdId)).filter((c) => !c.archived);
  const added = typeof sp.id === "string" ? contacts.find((c) => c.id === sp.id) : undefined;
  return (
    <>
      <section aria-labelledby="ours" className="flex flex-col gap-2">
        <h2 id="ours" className="font-semibold">
          Our contacts
        </h2>
        {sp.saved === "edit" ? <Banner>Contact saved.</Banner> : null}
        {sp.removed ? <Banner>Removed from the list. Old repairs still show it.</Banner> : null}
        {error && sp.at === "edit" ? <Banner tone="warn">{error}</Banner> : null}
        {contacts.length === 0 ? (
          <p className="text-sm text-muted">None yet. Add the building security desk, the landlord or a plumber you trust.</p>
        ) : null}
        <ul className="flex flex-col gap-2">
          {contacts.map((c) => (
            <li key={c.id} id={`c-${c.id}`} className="flex flex-col rounded-2xl bg-surface p-3">
              <div className="flex items-center gap-2">
                <a href={`tel:${c.phone}`} className="flex min-h-11 flex-1 flex-col justify-center">
                  <span className="font-medium">{c.name}</span>
                  <span className="text-xs text-muted">
                    {contactKindLabel(c.kind)} · {c.phone}
                    {c.note ? ` · ${c.note}` : ""}
                  </span>
                </a>
                <form action={archiveContact}>
                  <input type="hidden" name="contactId" value={c.id} />
                  <input type="hidden" name="back" value={back} />
                  <button className="min-h-11 rounded-xl px-3 text-sm text-muted" aria-label={`Remove ${c.name}`}>
                    Remove
                  </button>
                </form>
              </div>
              {editable ? (
                <details>
                  <summary className="min-h-11 cursor-pointer content-center text-sm text-muted">Edit {c.name}</summary>
                  <form action={saveContact} className="mt-2 flex flex-col gap-3">
                    <input type="hidden" name="contactId" value={c.id} />
                    <input type="hidden" name="back" value={back} />
                    <Fields c={c} prefix={c.id} />
                    <button className={secondaryButton}>Save changes</button>
                  </form>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      <section id="add" aria-labelledby="add-title" className="flex flex-col gap-3 card rounded-3xl p-4">
        <h2 id="add-title" className="font-semibold">
          Add a contact
        </h2>
        <form action={saveContact} className="flex flex-col gap-3">
          <input type="hidden" name="back" value={back} />
          <Fields prefix="new" />
          <button className={primaryButton}>Add contact</button>
        </form>
        {/* The result sits under the button and scrolls itself into view: otherwise, on a phone, the tap can
            look ignored because the message lands out of sight. */}
        {error && sp.at !== "edit" ? (
          <InView>
            <Banner tone="warn">{error}</Banner>
          </InView>
        ) : null}
        {sp.saved === "1" ? (
          <InView>
            <Banner>
              Contact added. Everyone in the flat can see it{added ? <>: <a href={`#c-${added.id}`} className="underline">{added.name}</a> is in the list above</> : null}.
            </Banner>
          </InView>
        ) : null}
      </section>
    </>
  );
}
