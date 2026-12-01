import { describe, expect, test } from "bun:test";

import {
  getEffectiveHost,
  getHostSubdomain,
  resolvePageKey,
} from "./page-host";

const domain = "status.example.com";

describe("getHostSubdomain", () => {
  test("base domain, localhost and IP addresses carry no page key", () => {
    expect(getHostSubdomain("status.example.com", domain)).toBeNull();
    expect(getHostSubdomain("status.example.com:443", domain)).toBeNull();
    expect(getHostSubdomain("localhost:3000", domain)).toBeNull();
    expect(getHostSubdomain("127.0.0.1:3000", domain)).toBeNull();
    expect(getHostSubdomain("203.0.113.10", domain)).toBeNull();
    expect(getHostSubdomain("[::1]:3000", domain)).toBeNull();
    expect(getHostSubdomain(undefined, domain)).toBeNull();
  });

  test("a host that only starts like localhost or an IP address is a custom domain", () => {
    expect(getHostSubdomain("localhost.acme.com", domain)).toBe(
      "localhost.acme.com",
    );
    expect(getHostSubdomain("10.0.0.5.acme.com", domain)).toBe(
      "10.0.0.5.acme.com",
    );
  });

  test("subdomains of the base domain and of localhost", () => {
    expect(getHostSubdomain("acme.status.example.com", domain)).toBe("acme");
    expect(getHostSubdomain("acme.localhost:3000", domain)).toBe("acme");
  });

  test("any other host is a custom domain", () => {
    expect(getHostSubdomain("status.acme.com:8443", domain)).toBe(
      "status.acme.com",
    );
  });
});

describe("resolvePageKey", () => {
  test("hostname mode for subdomains and custom domains", () => {
    expect(
      resolvePageKey({
        host: "Acme.status.example.com",
        pathname: "/events",
        statusPageDomain: domain,
      }),
    ).toEqual({ mode: "hostname", key: "acme" });
    expect(
      resolvePageKey({
        host: "status.acme.com",
        pathname: "/",
        statusPageDomain: domain,
      }),
    ).toEqual({ mode: "hostname", key: "status.acme.com" });
  });

  test("pathname mode on localhost", () => {
    expect(
      resolvePageKey({
        host: "localhost:3000",
        pathname: "/Acme/events",
        statusPageDomain: domain,
      }),
    ).toEqual({ mode: "pathname", key: "acme" });
    expect(
      resolvePageKey({ host: "localhost:3000", statusPageDomain: domain }),
    ).toEqual({ mode: "pathname", key: "" });
  });
});

describe("host normalisation", () => {
  test("case and a trailing dot do not change the page key", () => {
    expect(getHostSubdomain("ACME.Status.Example.com", domain)).toBe("acme");
    expect(getHostSubdomain("acme.status.example.com.", domain)).toBe("acme");
    expect(getHostSubdomain("status.example.com.:443", domain)).toBeNull();
    expect(getHostSubdomain("Status.Acme.com.", domain)).toBe(
      "status.acme.com",
    );
  });

  test("a list of hosts or an empty value is not a host", () => {
    const list = new Headers({
      host: "localhost:3000",
      "x-forwarded-host": "status.acme.com, status.other.com",
    });
    const empty = new Headers({ host: "localhost:3000" });
    empty.set("x-forwarded-host", "");

    expect(getEffectiveHost(list)).toBe("localhost:3000");
    expect(getEffectiveHost(empty)).toBe("localhost:3000");
    expect(getHostSubdomain("a.example.com, b.example.com", domain)).toBeNull();
  });

  test("a value with URL syntax in it is not a host", () => {
    for (const value of [
      "status.acme.com@other.example",
      "status.acme.com/other.example",
      "status.acme.com\\other.example",
      "status.acme.com?x",
      "status.acme.com#x",
      "status.acme.com:port",
    ]) {
      const headers = new Headers({ host: "localhost:3000" });
      headers.set("x-forwarded-host", value);
      expect(getEffectiveHost(headers)).toBe("localhost:3000");
    }
  });
});

describe("getEffectiveHost", () => {
  test("prefers the forwarded host", () => {
    const headers = new Headers({
      host: "localhost:3000",
      "x-forwarded-host": "status.acme.com",
    });

    expect(getEffectiveHost(headers)).toBe("status.acme.com");
    expect(getEffectiveHost(new Headers({ host: "localhost:3000" }))).toBe(
      "localhost:3000",
    );
    expect(getEffectiveHost(new Headers(), "fallback")).toBe("fallback");
  });
});
