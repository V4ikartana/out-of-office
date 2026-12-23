/**
 * The `mock` provider (AI_TOOL_REGISTRY §2.1): a scripted stand-in, not a model. Keyword rules map
 * English and Hinglish to tool calls so the whole pipeline can run in tests, dev and demos without a
 * network. Special markers simulate outages and misbehaving models.
 */
import { addDays } from "@/lib/dates";
import { resolveDay } from "./policy";
import {
  AiUnavailableError,
  type ChatMessage,
  type CompletionResponse,
  type ToolCall,
  type ToolDefinition,
} from "./types";

const UNIT_WORDS: Record<string, string> = {
  kg: "kg",
  kilo: "kg",
  kgs: "kg",
  g: "g",
  gm: "g",
  gram: "g",
  grams: "g",
  l: "l",
  litre: "l",
  liter: "l",
  litres: "l",
  ml: "ml",
  pcs: "pcs",
  pc: "pcs",
  pack: "pack",
  packet: "pack",
  dozen: "dozen",
  bunch: "bunch",
};

const tokens = (s: string) => Math.max(1, Math.ceil(s.length / 4));

function respond(
  messages: ChatMessage[],
  content: string,
  toolCalls: ToolCall[] = [],
): CompletionResponse {
  const input = messages.reduce((n, m) => n + tokens(m.content), 0);
  return {
    message: { role: "assistant", content, toolCalls },
    toolCalls,
    usage: {
      inputTokens: input,
      outputTokens: tokens(content + JSON.stringify(toolCalls)),
    },
    model: "mock",
  };
}

const call = (name: string, args: unknown): ToolCall[] => [
  { id: `mock_${name}`, name, argumentsJson: JSON.stringify(args) },
];

function groceryItems(text: string) {
  const items: { name: string; quantity: number; unit?: string }[] = [];
  const re =
    /(\d+(?:\.\d+)?)\s*([a-z]+)?\s+([a-z][a-z ]*?)(?=\s*(?:,|\band\b|\baur\b|\bdaal\b|\badd\b|\bto\b|\bplease\b|$))/g;
  for (const m of text.matchAll(re)) {
    const unit = m[2] ? UNIT_WORDS[m[2]] : undefined;
    const name = (unit || !m[2] ? m[3] : `${m[2]} ${m[3]}`).trim();
    if (name)
      items.push(
        unit
          ? { name, quantity: Number(m[1]), unit }
          : { name, quantity: Number(m[1]) },
      );
  }
  return items;
}

function guestArgs(text: string, today: string) {
  const count = /(\d+)\s*(?:guests?|friends?|people|log|dost)/.exec(text);
  const day =
    text
      .split(/\s+/)
      .map((w) => resolveDay(w.replace(/[^a-z]/g, ""), today))
      .find(Boolean) ?? null;
  const t = /\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|baje)\b/.exec(text);
  let time: string | null = null;
  if (t) {
    let h = Number(t[1]);
    if (t[3] === "pm" && h < 12) h += 12;
    if (t[3] === "am" && h === 12) h = 0;
    if (t[3] === "baje" && h < 10) h += 12; // "7 baje" in a guest context is evening
    if (h <= 23) time = `${String(h).padStart(2, "0")}:${t[2] ?? "00"}`;
  }
  return { count: count ? Number(count[1]) : null, day, time };
}

const CATEGORY_WORDS: [RegExp, string, string][] = [
  [/wi-?fi|internet|broadband/, "wifi", "Wi-Fi bill"],
  [/electricity|bijli/, "electricity", "Electricity bill"],
  [/\bgas\b|cylinder/, "gas", "Gas"],
  [/water|paani/, "water", "Water"],
  [/grocer|sabzi|vegetables/, "groceries", "Groceries"],
  [/zomato|swiggy|delivery|order/, "food_delivery", "Food delivery"],
];

type MockCall = { name: string; args: unknown };

/** Money: a payment to a resident, or a shared expense. Returns a question when a detail is missing. */
function moneyCall(text: string, today: string): MockCall | string | null {
  const amount = /(?:₹|rs\.?\s*)?(\d[\d,]*(?:\.\d{1,2})?)/.exec(text);
  const paid = /\b(paid|pay|spent|bhara|bhari|diye|diya|kharch|kar diye)\b/.test(text);
  if (!amount || !paid) return null;
  const paise = Math.round(Number(amount[1].replace(/,/g, "")) * 100);
  const to = /\b((?:demo )?resident [a-z])\s+ko\b/.exec(text) ?? /\bpaid\s+((?:demo )?resident [a-z])\b/.exec(text);
  const method = /\bupi|gpay|phonepe|paytm\b/.test(text) ? "upi" : /\bcash\b/.test(text) ? "cash" : /\b(bank|neft|imps)\b/.test(text) ? "bank_transfer" : null;
  if (to) {
    if (!method) return "How did you pay them: UPI, cash or bank transfer?";
    return { name: "draft_settlement", args: { to: to[1], amountPaise: paise, method } };
  }
  const everyone = /\b(everyone|all three|all of us|teeno|teenon|sab)\b/.test(text);
  if (!everyone) return "Who shares this: everyone, or only some of you?";
  const cat = CATEGORY_WORDS.find(([re]) => re.test(text)) ?? [null, "other", "Shared expense"];
  const date = /\b(yesterday|kal)\b/.test(text) ? addDays(today, -1) : today;
  return {
    name: "draft_expense",
    args: { description: cat[2], category: cat[1], date, totalPaise: paise, split: { method: "equal", people: ["everyone"] } },
  };
}

/** Meals, staff and expense lists. */
function homeCall(text: string, today: string): MockCall | null {
  const day =
    text
      .split(/\s+/)
      .map((w) => resolveDay(w.replace(/[^a-z]/g, ""), today))
      .find(Boolean) ?? today;
  const role = /\b(cook|maid|cleaner|driver)\b/.exec(text)?.[1];
  if (role && /\b(when|kab|schedule|timing|timings)\b/.test(text))
    return { name: "get_service_schedule", args: {} };
  if (role && /(nahi aa|not coming|won't come|wont come|on leave|chutti|absent|off)/.test(text))
    return { name: "draft_service_absence", args: { who: role, from: day } };
  if (/\b(menu|what's for|whats for|kya bana|kya banega)\b/.test(text)) return { name: "get_menu", args: {} };
  const meal = /\b(breakfast|nashta)\b/.test(text)
    ? "breakfast"
    : /\blunch\b/.test(text)
      ? "lunch"
      : /\b(dinner|raat)\b/.test(text)
        ? "dinner"
        : null;
  if (meal && /\b(skip|out|nahi khaunga|nahi khaungi|not eating|count me out)\b/.test(text))
    return { name: "draft_meal_choice", args: { date: day, meal, state: "out" } };
  if (meal && /\b(count me in|i'm in|im in|khaunga|khaungi|will eat)\b/.test(text))
    return { name: "draft_meal_choice", args: { date: day, meal, state: "in" } };
  if (/\b(expenses|kharche|spending)\b/.test(text)) return { name: "get_shared_expenses", args: {} };
  return null;
}


const DANGER = /\b(gas leak|smell (of )?gas|gas ki smell|fire|aag|smoke|dhuan|sparks?|short circuit|flood(ing)?|injur(ed|y))\b/;
const ISSUE_WORDS: [RegExp, string][] = [
  [/\b(tap|leak|leaking|pipe|flush|drain|nal)\b/, "plumbing"],
  [/\b(switch|socket|fan|light|bulb|wiring)\b/, "electrical"],
  [/\b(fridge|washing machine|geyser|microwave|ac|purifier)\b/, "appliance"],
  [/\b(wi-?fi|internet|router)\b/, "internet"],
  [/\b(cockroach|rats?|ants|mosquito|pest)\b/, "pest"],
  [/\b(lock|door lock|key)\b/, "security"],
];

/** D-076: menus and shopping, films, polls, repairs, guest changes, budgets and savings. */
function moreCall(text: string, today: string, original = text): MockCall | string | null {
  const day =
    text
      .split(/\s+/)
      .map((w) => resolveDay(w.replace(/[^a-z]/g, ""), today))
      .find(Boolean) ?? null;
  if (DANGER.test(text))
    return "If anyone is in danger, call 112 now, then the household's emergency contacts (Household → Emergency numbers). Once everyone is safe, I can draft a repair report.";
  const summarise = /\bsummar(?:ise|ize|y)\b.*\b(spending|money|expenses)\b/.test(text);
  if (summarise) {
    const m = /\b(\d{4}-(?:0[1-9]|1[0-2]))\b/.exec(text);
    return { name: "get_month_summary", args: m ? { month: m[1] } : {} };
  }
  if (/\bnothing planned\b/.test(text)) return { name: "get_menu", args: {} };
  const useUp = /\brecipe ideas? that use up:\s*(.+)$/i.exec(original);
  if (useUp)
    return `Test mode can't invent recipes. With the AI switched on, I'd suggest simple ideas using ${useUp[1].replace(/[.]+$/, "")}, and you'd check allergens yourself.`;
  if (/\b(budget)\b/.test(text)) {
    const cat = CATEGORY_WORDS.find(([re]) => re.test(text));
    return { name: "get_budget_summary", args: cat ? { category: cat[1] } : {} };
  }
  if (/\b(saved|savings|bachat)\b/.test(text)) return { name: "get_confirmed_savings", args: {} };
  // The title keeps the resident's own capitals.
  const watch = /\badd (.+?) to (?:the |our )?watch ?list\b/i.exec(original);
  if (watch) return { name: "draft_watchlist_item", args: { title: watch[1].replace(/\s*\(.*\)\s*$/, "").trim() } };
  if (/\b(movie|film|picture)\b/.test(text) && /\b(suggest|what should we watch|kya dekhe|kya dekhein|ideas?)\b/.test(text)) {
    const genre = /\b(comedy|drama|thriller|horror|romance|action|animation|documentary)\b/.exec(text)?.[1];
    return { name: "suggest_movies", args: genre ? { genres: [genre] } : {} };
  }
  const vote = /\b(?:let'?s vote on|poll on|vote karte hain)\s+(.+)/.exec(text);
  if (vote) {
    const q = vote[1].replace(/[.?!]+$/, "").trim();
    return { name: "draft_poll", args: { question: `${q.charAt(0).toUpperCase()}${q.slice(1)}?`, deadlineDate: addDays(today, 3) } };
  }
  const issue = ISSUE_WORDS.find(([re]) => re.test(text));
  if (issue && /\b(leak|leaking|broken|not working|kharab|band|tuta|toota|stopped)\b/.test(text)) {
    const title = text.replace(/[.!?]+$/, "").trim();
    return { name: "draft_issue", args: { title: `${title.charAt(0).toUpperCase()}${title.slice(1)}`.slice(0, 120), category: issue[1], severity: "medium" } };
  }
  if (/\b(guests?|notice)\b/.test(text) && /\b(cancel|cancelled|nahi aa rahe|not coming)\b/.test(text)) {
    if (!day) return "Which day's guest notice should I cancel?";
    return { name: "draft_guest_cancel", args: { noticeDate: day } };
  }
  const change = /\b(?:change|make it|update)\b.*?\b(\d{1,2})\s*(?:guests?|people|log)\b/.exec(text);
  if (change && /\bguests?\b/.test(text)) {
    if (!day) return "Which day's guest notice should I change?";
    return { name: "draft_guest_update", args: { noticeDate: day, changes: { guestCount: Number(change[1]) } } };
  }
  if (/\b(what should we buy|shopping list for|kya lana hai|what to buy)\b/.test(text))
    return { name: "suggest_shopping_list", args: {} };
  const meal = /\b(breakfast|nashta)\b/.test(text) ? "breakfast" : /\blunch\b/.test(text) ? "lunch" : /\b(dinner|raat)\b/.test(text) ? "dinner" : null;
  if (meal && /\b(suggest|ideas?|what should we (cook|make)|kya banaye)\b/.test(text)) {
    const servings = /\bfor (\d{1,2})\b/.exec(text);
    const budget = /\bunder (?:₹|rs\.?\s*)?(\d[\d,]*)/.exec(text);
    return {
      name: "suggest_menu",
      args: {
        date: day ?? today,
        meal,
        ...(servings ? { servings: Number(servings[1]) } : {}),
        ...(budget ? { budgetPaise: Number(budget[1].replace(/,/g, "")) * 100 } : {}),
      },
    };
  }
  return null;
}


const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const num = (w: string) => (/^\d+$/.test(w) ? Number(w) : NUMBER_WORDS[w]);

/**
 * BR-AI-04's example, scripted (D-077): "Four friends are coming Saturday; suggest dinner for seven under
 * 1,500 and prepare groceries." Round 1 looks up the menu grounding (and drafts the guest notice when a
 * time was given); round 2 drafts the meal plan and the grocery items as separate cards.
 */
function workflow(text: string, today: string) {
  const guests = /\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:friends?|guests?|people|log)\b/.exec(text);
  const servings = /\b(?:dinner|lunch|food|khana)\s+for\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\b/.exec(text);
  if (!guests || !servings || !/\b(grocer|groceries|shopping|saman)\b/.test(text)) return null;
  const g = guestArgs(text, today);
  if (!g.day) return null;
  const budget = /\bunder (?:inr |₹|rs\.?\s*)?(\d[\d,]*)/.exec(text);
  return {
    day: g.day,
    time: g.time,
    guests: num(guests[1]),
    servings: num(servings[1]),
    meal: /\blunch\b/.test(text) ? "lunch" : "dinner",
    budgetPaise: budget ? Number(budget[1].replace(/,/g, "")) * 100 : undefined,
  };
}

/** Test mode only: a fixed menu, plainly labelled as scripted. */
const SCRIPTED_DISH = "Veg pulao, dal tadka and raita";
const SCRIPTED_ITEMS = [
  { name: "Basmati rice", quantity: 1, unit: "kg" },
  { name: "Toor dal", quantity: 500, unit: "g" },
  { name: "Curd", quantity: 1, unit: "kg" },
  { name: "Onions", quantity: 1, unit: "kg" },
];

export function mockComplete(req: {
  messages: ChatMessage[];
  tools: ToolDefinition[];
  today: string;
}): CompletionResponse {
  const { messages } = req;
  const last = messages[messages.length - 1];
  if (!last) return respond(messages, "Hello.");

  if (last.role === "tool") {
    const asked = [...messages].reverse().find((m) => m.role === "user");
    const flow = asked ? workflow(asked.content.toLowerCase(), req.today) : null;
    if (flow) {
      const since = messages.slice(messages.lastIndexOf(asked!));
      const drafted = since.some((m) => m.toolCalls?.some((c) => c.name === "draft_meal_plan"));
      if (!drafted)
        return respond(messages, "", [
          { id: "mock_draft_meal_plan", name: "draft_meal_plan", argumentsJson: JSON.stringify({ entries: [{ date: flow.day, meal: flow.meal, dish: SCRIPTED_DISH }] }) },
          { id: "mock_draft_add_items", name: "draft_add_items", argumentsJson: JSON.stringify({ items: SCRIPTED_ITEMS }) },
        ]);
      const extra = flow.guests && flow.servings ? ` I took ${flow.servings} servings as ${flow.guests} guests plus residents; change it if that's wrong.` : "";
      return respond(
        messages,
        `Here are separate drafts you can confirm or cancel one by one. Menu (scripted test-mode idea): ${SCRIPTED_DISH}${flow.budgetPaise ? `; any cost against your budget is an estimate, prices aren't known` : ""}.${extra}${flow.time ? "" : " Tell me the arrival time and I'll draft the guest notice too."} I don't know what's in stock unless the pantry says so.`,
      );
    }

    let parsed: { summary?: string; error?: string; proposalId?: string } = {};
    try {
      parsed = JSON.parse(last.content);
    } catch {
      /* fall through */
    }
    if (parsed.error)
      return respond(messages, `I couldn't do that: ${parsed.error}`);
    if (parsed.proposalId)
      return respond(
        messages,
        "I've prepared it. Check the card below and tap Confirm if it's right.",
      );
    return respond(messages, parsed.summary ?? "Done looking.");
  }

  const text = last.content.toLowerCase();
  if (text.includes("[[mock:timeout]]"))
    throw new AiUnavailableError("timeout");
  if (text.includes("[[mock:error]]"))
    throw new AiUnavailableError("provider_error");
  if (text.includes("[[mock:unknown_tool]]"))
    return respond(messages, "", call("run_sql", { query: "select 1" }));
  if (text.includes("[[mock:bad_args]]"))
    return respond(messages, "", call("draft_add_items", {}));

  const has = (name: string) => req.tools.some((t) => t.name === name);

  if (
    /\b(balance|owe|owed|hisaab|settle)\b/.test(text) &&
    has("get_my_balance")
  )
    return respond(messages, "", call("get_my_balance", {}));
  const flow = workflow(text, req.today);
  if (flow && has("suggest_menu")) {
    const calls: ToolCall[] = [
      { id: "mock_suggest_menu", name: "suggest_menu", argumentsJson: JSON.stringify({ date: flow.day, meal: flow.meal, servings: flow.servings, ...(flow.budgetPaise ? { budgetPaise: flow.budgetPaise } : {}) }) },
    ];
    if (flow.time && flow.guests)
      calls.push({ id: "mock_draft_guest_notice", name: "draft_guest_notice", argumentsJson: JSON.stringify({ arrivalDate: flow.day, arrivalTime: flow.time, guestCount: flow.guests }) });
    return respond(messages, "", calls);
  }
  const more = moreCall(text, req.today, last.content);
  if (more) {
    if (typeof more === "string") return respond(messages, more);
    if (has(more.name)) return respond(messages, "", call(more.name, more.args));
  }
  const money = moneyCall(text, req.today);
  if (money) {
    if (typeof money === "string") return respond(messages, money);
    if (has(money.name)) return respond(messages, "", call(money.name, money.args));
  }
  const home = homeCall(text, req.today);
  if (home && has(home.name)) return respond(messages, "", call(home.name, home.args));
  if (/\brules?\b/.test(text) && has("get_house_rules"))
    return respond(messages, "", call("get_house_rules", {}));
  if (
    /\b(guests?|friends?|dost|coming over|aa rahe|aa rahi)\b/.test(text) &&
    has("draft_guest_notice")
  ) {
    const g = guestArgs(text, req.today);
    if (!g.count) return respond(messages, "How many guests are coming?");
    if (!g.day) return respond(messages, "Which day are they coming?");
    if (!g.time)
      return respond(messages, "Roughly what time will they arrive?");
    return respond(
      messages,
      "",
      call("draft_guest_notice", {
        arrivalDate: g.day,
        arrivalTime: g.time,
        guestCount: g.count,
      }),
    );
  }
  if (/\b(pantry|in stock|stock|do we have|ghar mein|khatam)\b/.test(text) && has("get_pantry"))
    return respond(messages, "", call("get_pantry", {}));
  if (/\b(grocer|groceries|list|shopping)\b/.test(text)) {
    const items = groceryItems(text);
    if (items.length && has("draft_add_items"))
      return respond(messages, "", call("draft_add_items", { items }));
    if (has("list_groceries"))
      return respond(messages, "", call("list_groceries", {}));
  }
  return respond(
    messages,
    "I can check balances, expenses, budgets and cashback, record an expense or a payment, read the house rules, the menu and the pantry, suggest meals, films or a shopping list, mark you in or out, add to the grocery list or the watchlist, draft or change a guest notice, report a repair or a staff absence, and start a poll. What would you like?",
  );
}
