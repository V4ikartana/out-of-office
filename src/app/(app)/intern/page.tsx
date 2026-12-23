import { formatPaise } from "@/domain/finance";
import { confirmAllIds, type Suggestion } from "@/domain/ai";
import { suggestionsFor } from "@/server/ai/suggestions";
import Link from "next/link";
import { Suspense } from "react";
import { Banner, Loading } from "@/app/(app)/finance/rent/ui";
import { HeroHeader } from "@/components/shell/page";
import { PAGE_LABELS } from "@/lib/copy";
import { formatIstDateTime } from "@/lib/dates";
import { requireMember } from "@/server/auth";
import {
  currentThread,
  internStatus,
  type DraftCard,
  type InternStatus,
} from "@/server/ai/gateway";
import {
  cancelDraft,
  confirmAllDrafts,
  confirmDraft,
  deleteInternHistory,
  sendToIntern,
  setInternConsent,
} from "./actions";
import { Composer, PendingButton } from "./composer";

export const metadata = { title: "Intern" };

const ERRORS: Record<string, string> = {
  off: "The Intern is switched off here. Everything works by hand.",
  consent: "Switch the Intern on for yourself first.",
  quota:
    "You've reached today's Intern limit. It resets at midnight, India time.",
  budget:
    "The Intern has used this month's household budget. Everything still works by hand.",
  empty: "Type something first.",
  paused:
    "The Intern isn't answering right now, so it's paused for a few minutes. Nothing was sent or saved.",
  failed: "That didn't work. Nothing was saved.",
  draft: "That draft can't be confirmed. Ask again for a fresh one.",
  expired:
    "That draft expired (they last 5 minutes). Ask again for a fresh one.",
};

const UNAVAILABLE: Record<string, string> = {
  timeout: "The Intern took too long to answer. Nothing was saved.",
  rate_limited:
    "The AI service is busy right now. Nothing was saved; try again in a minute.",
  provider_error: "The Intern isn't answering right now. Nothing was saved.",
  bad_response: "The Intern sent back something unreadable. Nothing was saved.",
  disabled: "The Intern is switched off. Nothing was sent.",
};

const STATUS_LABEL: Record<DraftCard["status"], string> = {
  pending: "Waiting for you",
  executed: "Done",
  cancelled: "Cancelled",
  expired: "Expired: ask again",
  failed: "Couldn't be done. Nothing changed",
};

export default function InternPage({ searchParams }: PageProps<"/intern">) {
  return (
    <>
      <HeroHeader label={PAGE_LABELS.intern}>
        <p className="text-muted">
          Unpaid, overconfident, and not allowed to touch anything without your
          sign-off.
        </p>
      </HeroHeader>
      <Suspense fallback={<Loading tall />}>
        <Intern searchParams={searchParams} />
      </Suspense>
    </>
  );
}

function ByHand() {
  const links = [
    ["/finance/expenses/new", "Add an expense"],
    ["/household/groceries", "Groceries"],
    ["/household/guests/new", "Guest notice"],
    ["/household/meals", "Meals"],
    ["/finance/settlements/new", "Record a payment"],
    ["/household/staff", "Staff"],
  ] as const;
  return (
    <nav aria-label="Do it by hand" className="flex flex-col gap-2">
      <p className="text-sm text-muted">Everything works by hand too:</p>
      <div className="grid grid-cols-2 gap-2">
        {links.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            className="flex min-h-11 items-center rounded-xl bg-surface px-3 text-sm font-medium"
          >
            {label}
          </Link>
        ))}
      </div>
    </nav>
  );
}

function Disclosure({ provider }: { provider: InternStatus["provider"] }) {
  return (
    <div className="flex flex-col gap-2 text-sm">
      <p className="font-semibold">What switching it on means</p>
      <ul className="list-disc pl-5">
        {provider === "mock" ? (
          <li>
            In this environment replies come from a scripted test stand-in.
            Nothing leaves the app&apos;s server.
          </li>
        ) : (
          <li>
            Your messages, and the household records the Intern looks up to
            answer them (balances, the grocery list, house rules), are sent to
            Google&apos;s Gemini API on its free tier. Under Google&apos;s
            current terms for that tier, Google may use this content to improve
            its products.
          </li>
        )}
        <li>
          Card and ID numbers are removed before anything is sent.
        </li>
        <li>
          Your chats are visible only to you, are deleted after 90 days, and you
          can delete them any time.
        </li>
        <li>
          It only prepares drafts. Nothing changes until you check the card and
          tap Confirm.
        </li>
        <li>
          It works as soon as you switch it on, for you alone; the others decide
          for themselves. To answer you it may read shared records (balances,
          lists, rules), including other residents&apos; names. You can switch
          it off any time.
        </li>
      </ul>
    </div>
  );
}

async function Intern({
  searchParams,
}: {
  searchParams: PageProps<"/intern">["searchParams"];
}) {
  const [query, me] = await Promise.all([searchParams, requireMember()]);
  const status = await internStatus(me);
  const error =
    typeof query.error === "string" ? ERRORS[query.error] : undefined;

  const internOn = status.provider !== "disabled" && status.enabled && status.mine && !status.pausedUntil;
  const ideas = await suggestionsFor(me, internOn);

  if (status.provider === "disabled")
    return (
      <>
        <p className="rounded-2xl bg-surface-sunken p-4 text-sm">
          {status.offReason}
        </p>
        <Ideas items={ideas} />
        <ByHand />
      </>
    );

  const banners = (
    <>
      {query.on ? <Banner>Switched on for you.</Banner> : null}
      {query.off ? (
        <Banner>
          Switched off for you. Drafts that were waiting are cancelled.
        </Banner>
      ) : null}
      {query.deleted ? <Banner>Your Intern history is deleted.</Banner> : null}
      {query.confirmed ? (
        <Banner>
          {Number(query.confirmed) > 1
            ? `Done: ${Number(query.confirmed)} drafts saved like any other change.`
            : "Done. It's saved like any other change."}
        </Banner>
      ) : null}
      {query.cancelled ? <Banner>Cancelled. Nothing changed.</Banner> : null}
      {error ? <Banner tone="warn">{error}</Banner> : null}
      {status.budgetNotice ? (
        <Banner tone="warn">
          {status.monthPercent >= 100
            ? "The Intern has used this month's AI budget. Everything still works by hand."
            : `The Intern has used ${status.monthPercent}% of this month's AI budget. Raising it needs everyone's agreement.`}
        </Banner>
      ) : null}
      {status.pausedUntil ? (
        <Banner tone="warn">
          The AI service failed a few times in a row, so the Intern is paused until{" "}
          {new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" }).format(new Date(status.pausedUntil))}.
          Drafts already waiting can still be confirmed.
        </Banner>
      ) : null}
    </>
  );

  if (!status.mine)
    return (
      <>
        {banners}
        <section className="flex flex-col gap-4 card rounded-3xl p-5">
          <Disclosure provider={status.provider} />
          <form action={setInternConsent}>
            <input type="hidden" name="on" value="1" />
            <PendingButton label="Switch the Intern on for me" busy="Saving…" />
          </form>
          <p className="text-xs text-muted">
            {status.switchedOn} of {status.residents} residents use it so far.
          </p>
        </section>
        <ByHand />
      </>
    );

  const { messages, cards } = await currentThread(me);
  const shown = new Set<string>();

  return (
    <>
      {banners}
      {!status.enabled ? (
        <p className="rounded-2xl bg-surface-sunken p-4 text-sm">
          You&apos;ve switched it on, but the Intern isn&apos;t set up in this
          environment yet. Nothing is sent.
        </p>
      ) : null}

      <Ideas items={ideas} />

      <section
        aria-label="Your chat with the Intern (only you can see it)"
        className="flex flex-col gap-3"
      >
        {messages.length === 0 && status.enabled ? (
          <p className="text-sm text-muted">
            Try: &quot;What&apos;s my balance?&quot;, &quot;Add 2 kg onions and
            1 l milk to the list&quot;, or &quot;3 friends coming Saturday 7
            pm&quot;.
          </p>
        ) : null}
        {messages.map((m, i) => (
          <div
            key={m.id}
            id={i === messages.length - 1 ? "latest" : undefined}
            className={`flex flex-col gap-2 ${m.role === "user" ? "items-end" : "items-start"}`}
          >
            <p
              className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm whitespace-pre-wrap ${m.role === "user" ? "bg-inverse text-inverse-ink" : "bg-surface"}`}
            >
              {m.error ? UNAVAILABLE[m.error] : m.text}
            </p>
            {m.proposalIds.map((id) => {
              const card = cards.get(id);
              if (!card || shown.has(id)) return null;
              shown.add(id);
              return <Card key={id} card={card} />;
            })}
            <ConfirmAll cards={m.proposalIds.map((id) => cards.get(id)).filter((c): c is DraftCard => !!c)} />
          </div>
        ))}
      </section>

      {status.enabled ? (
        <>
          {status.pausedUntil ? null : <Composer action={sendToIntern} />}
          <p className="text-xs text-muted">
            Today: {status.requestsToday} of {status.dailyRequests} questions.{" "}
            {status.provider === "mock"
              ? "Test mode: scripted replies, nothing leaves the server."
              : "Answers can be wrong; check every card."}
          </p>
          <p className="text-xs text-muted">
            This month, the whole household: {status.monthTokens.toLocaleString("en-IN")} tokens, {status.monthPercent}% of the
            monthly limit.{" "}
            {status.monthCostPaise === null
              ? "Cost in rupees isn't shown: no AI prices are set for this environment."
              : `About ${formatPaise(status.monthCostPaise)} at the list price (rate set ${status.rateAsOf ?? "by hand"}); on a free tier nothing is billed.`}
          </p>
        </>
      ) : null}

      <ByHand />

      <details className="text-sm">
        <summary className="min-h-11 cursor-pointer content-center text-muted">
          Privacy and settings
        </summary>
        <div className="mt-2 flex flex-col gap-3">
          <Disclosure provider={status.provider} />
          <form action={deleteInternHistory}>
            <PendingButton
              label="Delete all my Intern history"
              busy="Deleting…"
              tone="secondary"
            />
          </form>
          <form action={setInternConsent}>
            <input type="hidden" name="on" value="0" />
            <PendingButton
              label="Switch the Intern off for me"
              busy="Saving…"
              tone="secondary"
            />
          </form>
        </div>
      </details>
    </>
  );
}

/** Where each draft can be done by hand instead (every feature works without AI). */
const MANUAL: Record<string, string> = {
  draft_add_items: "/household/groceries",
  draft_guest_notice: "/household/guests/new",
  draft_expense: "/finance/expenses/new",
  draft_settlement: "/finance/settlements/new",
  draft_meal_choice: "/household/meals",
  draft_service_absence: "/household/staff",
  draft_cashback: "/finance/cashback",
  draft_meal_plan: "/household/meals/plan",
  draft_meal_preference: "/profile/food",
  draft_purchase: "/household/groceries",
  draft_guest_update: "/household/guests",
  draft_guest_cancel: "/household/guests",
  draft_issue: "/household/issues/new",
  draft_poll: "/household/polls/new",
  draft_watchlist_item: "/household/movies",
  draft_movie_poll: "/household/movies#plan",
};

function Card({ card }: { card: DraftCard }) {
  const manual = MANUAL[card.tool] ?? "/";
  return (
    <article
      className="flex w-full flex-col gap-2 rounded-3xl border border-line-strong bg-surface p-4"
      aria-label={`Draft: ${card.preview.title}`}
    >
      <p className="text-xs text-muted">Draft · {STATUS_LABEL[card.status]}</p>
      <h3 className="font-semibold">{card.preview.title}</h3>
      <ul className="flex flex-col gap-1 text-sm">
        {card.preview.lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
      {card.preview.notifies.length ? (
        <p className="text-sm">
          Will notify: {card.preview.notifies.join(", ")}
        </p>
      ) : null}
      {card.status === "pending" && card.token ? (
        <>
          <form action={confirmDraft}>
            <input type="hidden" name="proposalId" value={card.id} />
            <input type="hidden" name="token" value={card.token} />
            <PendingButton label="Confirm" busy="Saving…" />
          </form>
          <div className="flex items-center justify-between gap-2">
            <form action={cancelDraft}>
              <input type="hidden" name="proposalId" value={card.id} />
              <button
                type="submit"
                className="min-h-11 text-sm text-muted underline"
              >
                Cancel
              </button>
            </form>
            <Link
              href={manual}
              className="min-h-11 content-center text-sm underline"
            >
              Do it by hand instead
            </Link>
          </div>
          <p className="text-xs text-muted">
            Can be confirmed until {formatIstDateTime(card.expiresAt)}.
          </p>
        </>
      ) : null}
      {card.status === "failed" && card.error ? (
        <p className="text-xs text-muted">{card.error}</p>
      ) : null}
    </article>
  );
}

/** Several quiet drafts from one reply (D-077): one tap, but each still runs and can fail on its own. */
function ConfirmAll({ cards }: { cards: DraftCard[] }) {
  const ids = confirmAllIds(cards.map((c) => ({ id: c.id, status: c.status, quiet: c.quiet && !!c.token })));
  if (!ids.length) return null;
  return (
    <form action={confirmAllDrafts} className="flex w-full flex-col gap-1">
      {ids.map((id) => (
        <span key={id} hidden>
          <input type="hidden" name="proposalId" value={id} />
          <input type="hidden" name="token" value={cards.find((c) => c.id === id)!.token!} />
        </span>
      ))}
      <PendingButton label={`Confirm all ${ids.length}`} busy="Saving…" tone="secondary" />
      <p className="text-xs text-muted">None of these touch money or tell anyone, so they can go together.</p>
    </form>
  );
}

/**
 * Proactive suggestions (BR-AI-05, D-077): worked out without AI and shown only to you. A question card
 * sends its question to the Intern only when you tap it; nothing is saved and nobody else is told.
 */
function Ideas({ items }: { items: Suggestion[] }) {
  if (!items.length) return null;
  return (
    <section aria-labelledby="ideas-title" className="flex flex-col gap-2">
      <h2 id="ideas-title" className="font-semibold">
        Ideas for you
      </h2>
      <ul className="flex flex-col gap-2">
        {items.map((i) => (
          <li key={i.id} className="flex flex-col gap-2 rounded-2xl bg-surface p-3 text-sm">
            <span className="font-medium">{i.title}</span>
            <span className="text-muted">{i.body}</span>
            {i.prompt ? (
              <form action={sendToIntern}>
                <input type="hidden" name="text" value={i.prompt} />
                <PendingButton label="Ask the Intern" busy="Asking…" tone="secondary" />
              </form>
            ) : i.href ? (
              <Link href={i.href} className="min-h-11 content-center font-medium underline">
                Open
              </Link>
            ) : null}
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">Only you see these. Nothing is saved or sent until you ask.</p>
    </section>
  );
}
