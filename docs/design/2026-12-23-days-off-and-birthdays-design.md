# Days off and birthdays: design

Status: built (D-087).
No real names, dates or lists go in code or tests.

## Goal
On an office holiday the flat dresses up, says there's no office, and helps three people make a plan. On a resident's birthday the flat is theirs, and the others can plan it in secret.

## 1. Days off ("Officially Out of Office"; plain language: "Day off")
**The list.** Residents keep it in the app, under Household → Days off. Each entry has a name, a first and last day (1–7 days), a look, and whether the office is closed for it. Below, a **holiday** is an entry with the office closed and a **festival** is one without. Pasted lines are holidays unless marked otherwise. Paste several lines at once, check the preview, then save. Any resident can add, change or remove one, and each change is in the activity record. Two entries can't overlap. The look is suggested from the name and can be changed.

**Weekends.** Saturday and Sunday are off, as a constant in the domain code.

**Festivals that aren't office holidays.** A festival on a weekend is celebrated too: its look, greeting, page, answers and ideas all work the same.
- Its card says "Out of Office anyway" (plain language: "Weekend festival") and never "No office today".
- It doesn't count as a day off when working out breaks.
- It gets one reminder, 3 days before.
- A festival can also be added on a working day. The flat dresses up, the card shows only the name, and nothing suggests a day off.

**The break.** A pure function joins a holiday to the weekend and holidays touching it and returns the first day, last day and length. It also finds the best bridge: at most 3 working days of leave that join days off into a longer run. The bridge is only suggested if it adds at least 2 days beyond the leave taken.

**Home on the day**
- Drawing: that holiday's look.
- Greeting: "Happy Diwali," when it fits on one line; otherwise the usual greeting with the holiday in the line below. Quiet looks never say "Happy".
- "No office today", only when the holiday is on a weekday.
- A card with the name, the break and your answer.

**Home before the day.** From 7 days ahead, the same card appears without the decorations. The flat dresses up only on the day, midnight to midnight IST.

**Who's in.** Each holiday has a page with three answers: Up for plans, Maybe, Not this time.
- Everyone in the household sees answers, and the page says so above the buttons.
- An answer can be changed or cleared until the last day ends. No reason is asked for.
- Someone who hasn't answered is never named, counted or chased.

**Wishes.** On the day, one tap sends the flatmates good wishes, once per person. It says "Happy Diwali" when that fits and "good wishes" on quiet days.

**Ideas.** Anyone can add an idea (up to 140 characters) and tap "I'm in" on any idea. Anyone can "Put it on the calendar", which opens the existing calendar form filled in. Whoever added an idea can remove it.

## 2. Looks
One look for each day below, a plain look for anything else, and the birthday look.

| Look | In the flat | Tone |
|---|---|---|
| New Year | fireworks, the year in the sky, stars, a clock at midnight | festive |
| Makar Sankranti | kites, a spool, til laddoos | festive |
| Republic Day | flypast, tricolour pennants, the parade on TV | festive |
| Holi | powder clouds, splashes on every wall | festive |
| Good Friday | candles, lilies, the Intern resting | quiet |
| Maharashtra Day | hill fort, marigolds, dhol, vada pav; a hard hat for Labour Day | festive |
| Bakri Eid | crescent, lanterns, biryani | festive |
| Independence Day | the flag on the roof, petals, kites, jalebi | festive |
| Gandhi Jayanti | charkha, spectacles, doves | quiet |
| Diwali | diyas, marigolds, a sky lantern, rangoli, fireworks | festive |
| Maha Shivratri | a snowy mountain, trishul and damru, diyas, the Intern resting | quiet |
| Easter | painted eggs hidden in the rooms, hot cross bun, bunny ears | festive |
| Ganesh Chaturthi | Ganpati in a marigold arch, modak, dhol, a turban | festive |
| Onam | flower carpet, boat race on TV, sadya on a banana leaf | festive |
| Dussehra | Ravana's effigy burning, the Intern with a bow, marigolds on the laptop | festive |
| Bhai Dooj | tikka thali, diyas, sweets, presents | festive |
| Guru Nanak Jayanti | a lit golden dome, diyas, langar in the kitchen; no portraits | calm, no jokes |
| Eid ul-Fitr | crescent, mosque outline, lanterns, an envelope for Eidi | festive |
| Gudi Padwa | the gudi on the roof, marigolds, a turban | festive |
| Raksha Bandhan | a large rakhi, sweets, a present | festive |
| Janmashtami | dahi handi, a flute, a peacock feather | festive |
| Christmas | tree, snow on the roof, stockings, pudding, a Santa hat | festive |
| New Year's Eve | the year's number half turned over, a mirror ball, streamers, a clock near midnight, champagne on ice | festive |
| Day off (any other holiday) | "Out of office" sign, a parasol, sunglasses | festive |
| Festival (any other festival) | marigolds, lights and diyas | festive |

- **Quiet looks** have no jokes, party props or movement.
- **Respect:** gods and religious symbols are never the joke, never animated for fun, and the Intern never dresses as one.
- **The national flag** is drawn in its correct colours and proportions with a 24-spoke wheel, upright, with nothing above it or over it.
- **Sky:** it keeps the real time of day. Fireworks and crescents show after dark; by day the other props carry the look. The year is worked out, never typed.
- **Structure:** each look is its own file with three optional layers: behind the flat, in front, and on the Intern. Only today's look is loaded.
- **Words come first:** decorations never cover the greeting, room names or the emergency button. The drawing stays decorative for screen readers; the card carries the facts.
- **Off switch:** "Festive decorations" in Display and accessibility, on by default, per phone. Reduced motion shows still versions.
- **No preview:** decorations are a surprise and only appear on the day (D-088). The first release had a preview button.
- Emergency numbers stay plain and undecorated. An urgent repair still sits above everything.

## 3. Birthdays
**Adding one.** Profile → Birthday: day and month only, optional, removable at any time. No year and no age. Before saving, the page says: "Your flatmates will see this date. They can plan in a space you can't see." 29 February is kept on 28 February in other years.

**The secret space.** From 14 days before, the other residents see a page for planning: ideas with "I'm in", one agreed plan (what, when, where) and one birthday note each (up to 280 characters).

**On the day**
- For them: "Happy birthday", their name on the bunting, cake, balloons, a party hat for the Intern, their notes and the agreed plan. The ideas are never shown to them.
- For the others: the same decorations, with "It's Demo Resident A's birthday."
- A birthday beats a holiday for decorations; the day-off card still shows.
- Two birthdays on one day: both names, and each person still can't see their own planning.

Notes and the plan stay readable to that person for 7 days after the birthday. The whole space is deleted 30 days after it.

**Keeping the secret.** The database enforces this, not the screen:
- Row-level policies refuse the birthday person's own space. Only the notes and plan open to them, at midnight IST on the day. Every read and write also checks this.
- Planning writes nothing to the activity record, because every resident can read that.
- Notifications about it go to the others only.
- The Intern and connected AI agents get no access to it for anyone. It isn't in the calendar feed or data exports, except a resident's own notes in their own export.
- Changing or removing a birthday deletes its planning space, so nobody can move their date to today to peek.
- One limit the app can't hide: shared expenses are visible to everyone. The planning page says to add the gift after the day.
- With only one other resident, the space still works. With none, it doesn't appear.

## 4. Reminders
A new notification category, "Days off and birthdays", on by default, with the usual in-app and push switches. Each is sent once per person.

| When (IST) | Who | Says |
|---|---|---|
| 21 days before, 10:00 | everyone, only if there is a bridge | "Take 3 days off and get 9 in a row." |
| 3 days before, 10:00 | everyone | "Friday is off. Any plans?" For a festival, the inbox says "Saturday is Christmas. Any plans?" and the lock screen "A festival is coming up. Any plans?" |
| The day, 08:00 | everyone, weekday holidays only | "No office today." |
| When someone adds an idea | the others, in the evening round-up | "Someone has an idea for a day off." |
| When someone sends wishes | the others | "A flatmate sent you a festival wish." |
| 7 days before a birthday, 10:00 | the others | "A birthday is coming up." |
| The day of a birthday, 08:00 | the birthday person | "Happy birthday." |
| The day of a birthday, 08:00 | the others | "There's a birthday today." |

Quiet looks use plain wording. Lock-screen text never names whose birthday it is. If a holiday is added late, reminders whose time has passed are skipped, not sent together.

## 5. Data
New tables, all with `household_id`, row-level security, explicit grants and writes through functions only:
- `holidays` (name, first_day, last_day, look, office_closed)
- `holiday_answers` (holiday, resident, answer)
- `holiday_ideas`, `holiday_idea_votes`, `holiday_wishes`
- `birthdays` (resident, month, day)
- `birthday_ideas`, `birthday_idea_votes`, `birthday_plans`, `birthday_notes` (each names the birthday person and the year)

Pure logic lives in `src/domain/occasions`: today's occasion, breaks and bridges, look suggestions, list parsing, reminder dates. Reminders join the existing 15-minute scheduled job. When a resident moves out, their birthday and its planning space are deleted.

## 6. If something goes wrong
- The occasion can't load: Home shows the ordinary flat.
- A pasted line can't be read: it's shown with the reason, and the rest can still be saved.
- A look is unknown: the plain day-off or festival look is used.

## 7. Testing
- **Domain:** festivals never counted as days off; breaks and bridges across weekends, month and year ends; two holidays in one week; 29 February; IST midnight; list parsing.
- **Database:** another household sees nothing; the birthday person is refused every read and write of their space before the day and sees only notes and plan on it; the activity record, notifications, exports, Intern and agent tools contain nothing about it; reminders are sent once and skipped when late.
- **Browser, on a phone screen:** each look with nothing covering text; paste a list; answer and clear; plan a birthday as one resident and check the other sees nothing; reduced motion, light mode, plain language, decorations off; accessibility checks.

## 8. Build order
1. The list of holidays and festivals, breaks and all the looks.
2. Answers, ideas and reminders.
3. Birthdays.

Each part is tested and committed separately. The real list is typed into the app by a resident, never into code.

## Not included
Leave balances or leave requests, importing the company's calendar, celebrations for guests or household staff, AI-written greetings, and looking up festival dates automatically (many depend on the moon or region, so residents enter them).
