import { describe, expect, it } from "vitest";
import { decodeSaved, displayAddress, encodeSaved, hostOf, isToolTab, isWebAddress, openingAddress, startAddress, toAddress,
  siteName,
} from "../page/address";

describe("a site's short name", () => {
  it("is the name people know it by", () => {
    expect(["github.com", "gist.github.com", "www.bbc.co.uk", "localhost:10033", "127.0.0.1", "t.co"].map(siteName)).toEqual([
      "github", "github", "bbc", "localhost:10033", "127.0.0.1", "t",
    ]);
  });
});

describe("what the user typed", () => {
  it("keeps a web address as it is", () => {
    expect(toAddress("https://example.com/a?b=1#c")).toBe("https://example.com/a?b=1#c");
    expect(toAddress("  http://example.com  ")).toBe("http://example.com");
  });

  it("completes a bare name, and uses http for this computer", () => {
    expect(toAddress("example.com")).toBe("https://example.com");
    expect(toAddress("example.com/path")).toBe("https://example.com/path");
    expect(toAddress("staging.example.co.kr:8443/admin")).toBe("https://staging.example.co.kr:8443/admin");
    expect(toAddress("localhost:3000")).toBe("http://localhost:3000");
    expect(toAddress("192.168.0.10/admin")).toBe("http://192.168.0.10/admin");
  });

  it("searches for anything that is not an address", () => {
    expect(toAddress("how to bake bread")).toBe("https://www.google.com/search?q=how%20to%20bake%20bread");
    expect(toAddress("rightplace")).toBe("https://www.google.com/search?q=rightplace");
    expect(toAddress("file:///etc/passwd")).toBe("https://www.google.com/search?q=file%3A%2F%2F%2Fetc%2Fpasswd");
  });

  it("answers nothing for nothing", () => {
    expect(toAddress("   ")).toBeNull();
    expect(toAddress(undefined)).toBeNull();
    expect(toAddress(7)).toBeNull();
  });

  it("tells a web address from every other kind", () => {
    expect(isWebAddress("https://example.com/")).toBe(true);
    for (const value of ["file:///etc/passwd", "javascript:alert(1)", "about:blank", "example.com", "", null]) {
      expect(isWebAddress(value), String(value)).toBe(false);
    }
  });
});

describe("where a browser opens", () => {
  it("starts at the address of its settings, given as an object or as stored text", () => {
    expect(startAddress({ url: "example.com" })).toBe("https://example.com");
    expect(startAddress(JSON.stringify({ url: "https://example.com/start" }))).toBe("https://example.com/start");
    expect(startAddress({})).toBeNull();
    expect(startAddress("not json")).toBeNull();
    expect(startAddress(null)).toBeNull();
  });

  it("comes back to the last page while its start address is unchanged", () => {
    const saved = decodeSaved(encodeSaved({ start: "https://example.com", url: "https://example.com/deep/page" }));
    expect(openingAddress("https://example.com", saved)).toBe("https://example.com/deep/page");
    // The start address was changed in the settings: that is where it opens now.
    expect(openingAddress("https://other.example", saved)).toBe("https://other.example");
    expect(openingAddress("https://example.com", null)).toBe("https://example.com");
  });

  it("opens a tool tab at its last page, or at nothing", () => {
    expect(isToolTab("tool:@rightplace/browser:8f2c")).toBe(true);
    for (const id of ["0b6f9c1e-resource", "", null, undefined]) expect(isToolTab(id), String(id)).toBe(false);
    expect(openingAddress("", null)).toBeNull();
    expect(openingAddress("", decodeSaved(encodeSaved({ start: "", url: "https://example.com/page" })))).toBe("https://example.com/page");
    // A Resource's saved page is not a tool tab's.
    expect(openingAddress("", { start: "https://example.com", url: "https://example.com/deep" })).toBeNull();
  });

  it("ignores a saved value that is not a web address", () => {
    expect(decodeSaved(null)).toBeNull();
    expect(decodeSaved("{")).toBeNull();
    expect(decodeSaved(JSON.stringify({ start: "https://example.com", url: "javascript:alert(1)" }))).toBeNull();
    expect(decodeSaved(JSON.stringify({ url: "https://example.com/" }))).toBeNull();
  });

  it("names the host of an address", () => {
    expect(hostOf("https://example.com:8443/a")).toBe("example.com:8443");
    expect(hostOf("nothing")).toBe("");
  });

  it("shows an address without its scheme or trailing slash, cut to 200 characters", () => {
    expect(displayAddress("https://example.com/")).toBe("example.com");
    expect(displayAddress("http://example.com/a/")).toBe("example.com/a");
    expect(displayAddress("https://example.com/a?b=1#c")).toBe("example.com/a?b=1#c");
    expect(displayAddress(null)).toBe("");
    expect(displayAddress(undefined)).toBe("");
    expect(displayAddress("https://example.com/" + "a".repeat(300))).toHaveLength(200);
  });
});
