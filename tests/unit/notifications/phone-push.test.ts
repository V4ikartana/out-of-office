import { describe, expect, it } from "vitest";
import { checkPhone, register, type PhonePush } from "@/lib/phone-push";

/** A pretend phone plus the list of addresses the server has for this resident. */
function phone(o: { permission?: NotificationPermission; address?: string | null; server?: string[]; wanted?: boolean; offline?: boolean; subscribeFails?: boolean; saveFails?: boolean }) {
  const s = { address: o.address ?? null, server: new Set(o.server ?? []), wanted: o.wanted ?? false, made: 0 };
  const sub = (endpoint: string) => ({ endpoint, unsubscribe: async () => ((s.address = null), true) }) as unknown as PushSubscription;
  const p: PhonePush = {
    permission: () => o.permission ?? "granted",
    current: async () => (s.address ? sub(s.address) : null),
    subscribe: async () => {
      if (o.subscribeFails) throw new Error("refused");
      s.address = `new-${++s.made}`;
      return sub(s.address);
    },
    known: async (e) => (o.offline ? null : s.server.has(e)),
    save: async (x) => (o.saveFails ? false : (s.server.add(x.endpoint), true)),
    wanted: () => s.wanted,
    setWanted: (on) => void (s.wanted = on),
  };
  return { s, p };
}

describe("a phone stays registered", () => {
  it("leaves a registered phone alone, and remembers it was turned on here", async () => {
    const { s, p } = phone({ address: "a", server: ["a"] });
    expect(await checkPhone(p)).toBe("on");
    expect(s).toMatchObject({ address: "a", made: 0, wanted: true });
  });

  it("gets a new address when the server has forgotten the phone", async () => {
    const { s, p } = phone({ address: "expired", wanted: true });
    expect(await checkPhone(p)).toBe("on");
    expect(s.address).toBe("new-1");
    expect([...s.server]).toEqual(["new-1"]);
  });

  it("gets a new address when the phone itself lost it", async () => {
    const { s, p } = phone({ address: null, wanted: true });
    expect(await checkPhone(p)).toBe("on");
    expect(s.server.has("new-1")).toBe(true);
  });

  it("says off, and signs nobody up, when this resident never turned it on here", async () => {
    const { s, p } = phone({ address: "someone-elses" });
    expect(await checkPhone(p)).toBe("off");
    expect(s).toMatchObject({ address: "someone-elses", made: 0 });
    expect(s.server.size).toBe(0);
  });

  it("does nothing without permission, or when the server can't be reached", async () => {
    const denied = phone({ permission: "denied", address: "a", wanted: true });
    expect(await checkPhone(denied.p)).toBe("off");
    expect(denied.s.made).toBe(0);
    const offline = phone({ address: "a", wanted: true, offline: true });
    expect(await checkPhone(offline.p)).toBe("on");
    expect(offline.s).toMatchObject({ address: "a", made: 0 });
  });

  it("says off when a new address can't be had or saved, and keeps trying next time", async () => {
    for (const o of [{ subscribeFails: true }, { saveFails: true }]) {
      const { s, p } = phone({ address: "expired", wanted: true, ...o });
      expect(await checkPhone(p)).toBe("off");
      expect(s).toMatchObject({ address: null, wanted: true });
    }
  });

  it("turning on registers the phone", async () => {
    const { s, p } = phone({});
    expect(await register(p)).toBe(true);
    expect(s.wanted).toBe(true);
  });
});
