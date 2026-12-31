export type Endpoint =
  | { ok: true; url: string; origin: string; host: string; loopback: boolean; plain: boolean }
  | { ok: false; reason: string };

export function isLoopbackHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "localhost" || h === "[::1]") return true;
  const m = /^127\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  return [m[1], m[2], m[3]].every((n) => Number(n) <= 255);
}

const fail = (reason: string): Endpoint => ({ ok: false, reason });

/** The reason never echoes the input, so a pasted password cannot reach the screen. */
export function parseBaseUrl(text: string): Endpoint {
  const trimmed = text.trim();
  if (trimmed === "") return fail("Enter an address.");
  // Check the raw text too: `new URL` reports an empty query or fragment as "".
  if (trimmed.includes("?") || trimmed.includes("#")) {
    return fail("The address must not contain a query string or fragment.");
  }
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return fail("That is not a valid address.");
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    return fail("The address must start with https:// or http://.");
  }
  if (u.username !== "" || u.password !== "") {
    return fail("The address must not contain a user name or password.");
  }
  if (u.hostname === "") return fail("That is not a valid address.");
  const loopback = isLoopbackHost(u.hostname);
  const path = u.pathname.replace(/\/+$/, "");
  return {
    ok: true,
    url: `${u.origin}${path}`,
    origin: u.origin,
    host: u.hostname,
    loopback,
    plain: u.protocol === "http:",
  };
}
