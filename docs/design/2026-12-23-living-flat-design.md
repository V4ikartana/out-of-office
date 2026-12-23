# The living flat: motion and UI redesign

*2026-12-23. Status: direction approved by the household ("much more creative"), on condition that no feature is dropped. Built on dev only until the next authorised release.*

## Idea
Home is a cutaway drawing of the flat. Rooms are the app's sections. A room is lit only when something in it needs the viewer (a vote, a payment to confirm, an expense in progress). Doing it turns the light off. Lights never show who is home or what another resident has or hasn't done.

## Rules
1. **Nothing is removed.** Every existing route, form, action, permission and URL stays. This changes the shell, the home screen, the hub screens and the motion, not behaviour.
2. **Words first.** Drawings are an extra way in. Every room also lists everything in it by name. When nothing in the room needs the viewer, the room opens straight on that list.
3. **At most the same number of taps as today** for every destination in the map below.
4. **Emergency is always one tap from Home,** plain, red, with no theatrics (FSD-CARE-01-AC2, A-12). Urgent repairs stay as a plain red banner above everything on Home.
5. **Motion never blocks.** A save goes to the server at once; the receipt, ticket or stamp plays alongside it and is skippable. The receipt prints only after the save succeeds. A failure shows the plain error.
6. **Reduce motion** (phone or app setting) shows every end state at once. Plain-language mode and light mode keep working.
7. Money stays integer paise through `src/domain/finance`; rolling digits only display the server's figure.

## Where every screen lives
Always on screen: header (Inbox, Profile), five tabs, and on Home the quick-add button (Expense, Grocery item, Guest, Meal) and Emergency numbers.

| Place | Screens |
|---|---|
| Home, the flat | `/` with balance, month's spend, budget progress, movie night, the next three meals, guests this week, decisions and house rules waiting, urgent repairs, unread count |
| Cost Centre | `/finance` `/finance/expenses` `/finance/expenses/[id]` `/finance/expenses/new` `/finance/expenses/receipt` `/finance/settlements` `/finance/settlements/new` `/finance/rent` `/finance/rent/allocations/new` `/finance/rent/allocations/[id]` `/finance/rent/charges/[month]` `/finance/rent/rooms` `/finance/bills` `/finance/cashback` `/finance/deposits` `/finance/budgets` `/finance/me` `/finance/summary` `/finance/digest` `/finance/statements` `/finance/statements/[month]` `/finance/ledger` `/finance/export` |
| Mandatory Downtime | `/household/movies` `/household/polls` `/household/polls/new` `/household/polls/[id]` |
| Food for Thought (kitchen) | `/household/meals` `/household/meals/plan` `/household/meals/cook-sheet` `/household/meals/ingredients` `/household/groceries` `/household/pantry` |
| Household (hall) | `/household` `/household/staff` `/household/staff/[id]` `/household/guests` `/household/guests/new` `/household/guests/[id]` `/household/decisions` `/household/decisions/[id]` `/household/rules` `/household/rules/propose` `/household/calendar` `/household/issues` `/household/issues/new` `/household/issues/[id]` `/household/emergency` `/household/vault` `/household/vault/new` `/household/vault/[id]` `/household/vault/contacts` `/household/vault/export` `/household/assets` `/household/assets/new` `/household/assets/[id]` `/household/residents` `/household/move-in` `/household/exit/[id]` |
| Roof | `/intern` |
| Bell, top right | `/inbox` |
| Person, top right | `/profile` `/profile/notifications` `/profile/display` `/profile/food` `/profile/upi` `/profile/install` `/profile/privacy` `/profile/offboarding`, sign out |
| Before the flat (front door) | `/login` `/welcome` `/invite/[token]` `/not-configured` `/offline` |

The Household tab keeps its full directory of today's 15 links, including groceries, meals, pantry, movies and polls, so nobody has to relearn where things are. "Quarterly results" (the joke on Home) moves to the Household noticeboard.

## Build order (dev)
1. **Movement:** springs, camera, room panel, tab light. One drawing stays in the signed-in layout and a camera moves over it (built this way instead of React `<ViewTransition>`).
2. **Home:** the flat, lights from the queries Home already runs.
3. **Money:** receipt, rolling balances, settling up.
4. **Downtime, Household, Kitchen:** tickets, stamps, lids.
5. **Everything else:** remaining screens, light mode, plain-language and reduced-motion passes.

## Tests
- A unit test reads `src/app` and fails if a page has no place in the map (kept in code, used to draw the room lists), or if a room list drops a link that exists today.
- An e2e test reaches every listed screen from Home by tapping.
- The existing tap-through (every screen, dark and light, axe) and all feature flows keep passing unchanged.
- Frame pacing under 4x CPU slowdown; a real iPhone check before release.

## Known limit
Motion, sound and the silent switch have only been checked in desktop Chromium. A real iPhone check is needed before release.

## Sound (asked for on 2026-12-23)
Short effects follow something the resident just did: printer, tear, ticket punch, stamp, lid, light switch. They are made with Web Audio (`src/lib/sound.ts`), carry no information of their own, never play on the emergency page, and are switched off per device in Display and accessibility.
