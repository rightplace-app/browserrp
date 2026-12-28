import { describe, expect, it } from "vitest";
import { peopleAt, tabToTell } from "../page/presence.js";

const common = new Map([["a", "https://www.desk.example/chairs"]]);
const tab = (url: string | null, id = "a") => ({ id, url, title: "" });

describe("who is at which tab", () => {
  it("tells a tab only while its website is shown", () => {
    expect(tabToTell(tab("https://desk.example/tables"), common)).toBe("a");
    expect(tabToTell(tab("https://other.example/"), common)).toBeNull();
    expect(tabToTell(tab("https://desk.example/", "mine"), common)).toBeNull();
    expect(tabToTell(tab(null), common)).toBeNull();
    expect(tabToTell(null, common)).toBeNull();
  });

  it("shows everybody once, never oneself, and nobody who does not use this Browser", () => {
    const peer = (who: unknown, at: unknown, v: unknown = 1) => ({ peerId: "p", state: { v, who, tab: at } });
    const at = peopleAt(
      [peer("ben", "a"), peer("ben", "a"), peer("me", "a"), peer("stranger", "a"), peer("cho", "b"), peer("cho", 7), peer("cho", "a", 2), { peerId: "x", state: null }],
      new Set(["me", "ben", "cho"]),
      "me",
    );
    expect([...at]).toEqual([["a", ["ben"]], ["b", ["cho"]]]);
  });
});
