import { createExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeAll, expect, test, vi } from "vitest";
import { accessIdentity, personOrAgentIdentity, type Identify } from "../src/server/identity.ts";
import worker, { ConnectaApi, type Env, HqApi } from "../src/server/worker.ts";
import { agentFor, type Saved } from "../verify/agent.ts";

const TEAM = "team.cloudflareaccess.com";
const ARTIFAX = "artifax-audience";
const CONNECTA = "connecta-audience";
const HQ = "dashboard-audience";
const REFUSED = { ok: false, status: 401 };
const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };

let keys: CryptoKeyPair;
let browser: Identify;
let connecta: Identify;

beforeAll(async () => {
  keys = (await crypto.subtle.generateKey(
    { ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const options = { teamDomain: TEAM, keys: async () => ({ kind: "key", key: keys.publicKey }) as const };
  browser = accessIdentity({ ...options, audience: ARTIFAX });
  connecta = personOrAgentIdentity({ ...options, audience: CONNECTA });
});

const base64url = (bytes: Uint8Array) => bytes.toBase64({ alphabet: "base64url", omitPadding: true });

const tokenFor = async (audience: string, claims: Record<string, unknown> = {}) => {
  const now = Math.floor(Date.now() / 1000);
  const parts = [
    { alg: "RS256", kid: "test", typ: "JWT" },
    {
      iss: `https://${TEAM}`,
      aud: [audience],
      sub: "alice",
      email: "Alice@example.com",
      type: "app",
      iat: now,
      exp: now + 60,
      ...claims,
    },
  ];
  const body = parts.map((part) => base64url(new TextEncoder().encode(JSON.stringify(part)))).join(".");
  const signature = await crypto.subtle.sign(RSA, keys.privateKey, new TextEncoder().encode(body));
  return `${body}.${base64url(new Uint8Array(signature))}`;
};

const withHeaders = (headers: Record<string, string>) => new Request("https://artifax.internal/agent/mcp", { headers });
const person = (token: string) => withHeaders({ "cf-access-jwt-assertion": token });

test("a person is the same author in the browser and through Connecta", async () => {
  const alice = { ok: true, author: "alice@example.com" };
  expect(await browser(person(await tokenFor(ARTIFAX)))).toEqual(alice);
  expect(await connecta(person(await tokenFor(CONNECTA)))).toEqual(alice);
});

test("a sign-in made for one of them doesn't work on the other, and an old one doesn't work at all", async () => {
  expect(await browser(person(await tokenFor(CONNECTA)))).toEqual(REFUSED);
  expect(await connecta(person(await tokenFor(ARTIFAX)))).toEqual(REFUSED);
  expect(await connecta(person(await tokenFor(CONNECTA, { exp: 1 })))).toEqual(REFUSED);
  expect(await connecta(person("not-a-token"))).toEqual(REFUSED);
});

test("Connecta names an agent, and nothing else can claim to be one", async () => {
  const agent = { authorization: "Bearer agent:joe" };
  expect(await connecta(withHeaders(agent))).toEqual({ ok: true, author: "agent:joe" });
  expect(await browser(withHeaders(agent))).toEqual(REFUSED);
  expect(await connecta(withHeaders({ ...agent, "cf-access-jwt-assertion": await tokenFor(CONNECTA) }))).toEqual(
    REFUSED,
  );
  for (const authorization of ["Bearer joe", "Bearer agent:", "Bearer agent:joe smith", "Bearer agent:a@example.com"]) {
    expect(await connecta(withHeaders({ authorization }))).toEqual(REFUSED);
  }
  expect(await connecta(withHeaders({}))).toEqual(REFUSED);
});

test("sign-in keys being unavailable isn't the person's fault", async () => {
  const keysDown = personOrAgentIdentity({
    teamDomain: TEAM,
    audience: CONNECTA,
    keys: async () => ({ kind: "unavailable" }) as const,
  });
  expect(await keysDown(person(await tokenFor(CONNECTA)))).toEqual({ ok: false, status: 503 });
});

test("artifax won't start without knowing whose sign-ins to accept", () => {
  expect(() => personOrAgentIdentity({ teamDomain: TEAM, audience: "" })).toThrow("Access");
  expect(() => accessIdentity({ teamDomain: "", audience: ARTIFAX })).toThrow("Access");
});

const live: Env = {
  DB: env.DB,
  FILES: env.FILES,
        RESEARCH: env.RESEARCH,
  ASSETS: { fetch: async () => new Response("page") } as unknown as Fetcher,
  BROWSER: { fetch: async () => new Response("") } as unknown as Fetcher,
  APP_ORIGIN: "https://pages.example.com",
  CONTENT_ORIGIN: "https://pages-content.example.net",
  CONTENT_LINK_KEY: "test-key-test-key-test-key-test-key",
  ACCESS_TEAM_DOMAIN: TEAM,
  ACCESS_AUD: ARTIFAX,
  CONNECTA_ACCESS_AUD: CONNECTA,
  HQ_ACCESS_AUD: HQ,
};

const throughConnecta = (headers: Record<string, string>) =>
  agentFor({
    url: "https://artifax.internal",
    headers,
    fetch: (url, init) =>
      new ConnectaApi(createExecutionContext(), live).fetch(new Request(url, init as RequestInit<never>)),
  });

const publishKeys = async () => {
  const key = { ...((await crypto.subtle.exportKey("jwk", keys.publicKey)) as JsonWebKey), kid: "test", use: "sig" };
  vi.stubGlobal("fetch", async () => Response.json({ keys: [key] }));
};

afterEach(() => {
  vi.unstubAllGlobals();
});

test("Connecta's private entrance serves its agents and nothing else", async () => {
  const joe = throughConnecta({ authorization: "Bearer agent:joe" });
  expect(await joe.create("Plan", { "index.html": "<h1>Plan</h1>" })).toMatchObject({ createdBy: "joe (agent)" });
  const entrance = new ConnectaApi(createExecutionContext(), live);
  expect((await entrance.fetch(withHeaders({}))).status).toBe(401);
  expect((await entrance.fetch(new Request("https://artifax.internal/api/artifacts"))).status).toBe(404);
});

test("the live worker takes Connecta's sign-ins at the private entrance and its own everywhere else", async () => {
  await publishKeys();
  const [own, connectas] = [await tokenFor(ARTIFAX), await tokenFor(CONNECTA)];
  const alice = throughConnecta({ "cf-access-jwt-assertion": connectas });
  expect(await alice.create("Plan", { "index.html": "" })).toMatchObject({ createdBy: "alice@example.com" });
  const entrance = new ConnectaApi(createExecutionContext(), live);
  expect((await entrance.fetch(person(own))).status).toBe(401);

  const me = (token: string) =>
    worker.fetch(new Request(`${live.APP_ORIGIN}/api/me`, { headers: { "cf-access-jwt-assertion": token } }), live);
  expect(await (await me(own)).json()).toEqual({ author: "alice@example.com" });
  expect((await me(connectas)).status).toBe(401);
});

const askHq = (path: string, headers: Record<string, string>, init: RequestInit = {}) =>
  new HqApi(createExecutionContext(), live).fetch(new Request(`https://artifax.internal${path}`, { ...init, headers }));

test("the dashboard's entrance takes its own people, Connecta's people and named agents, and nobody else", async () => {
  await publishKeys();
  const joe = { authorization: "Bearer agent:joe" };
  const startedBy = async (headers: Record<string, string>) => {
    const response = await askHq("/hq/docs", headers, { method: "POST", body: '{"title":"Plan"}' });
    return response.ok ? (await response.json<{ artifact: Saved }>()).artifact.createdBy : response.status;
  };
  expect(await startedBy({ "cf-access-jwt-assertion": await tokenFor(HQ) })).toBe("alice@example.com");
  expect(await startedBy({ "cf-access-jwt-assertion": await tokenFor(CONNECTA) })).toBe("alice@example.com");
  expect(await startedBy(joe)).toBe("joe (agent)");
  expect(await startedBy({ "cf-access-jwt-assertion": await tokenFor(ARTIFAX) })).toBe(401);
  expect(await startedBy({ "cf-access-jwt-assertion": await tokenFor(HQ, { exp: 1 }) })).toBe(401);
  expect(await startedBy({ ...joe, "cf-access-jwt-assertion": await tokenFor(HQ) })).toBe(401);
  expect(await startedBy({ authorization: "Bearer alice@example.com" })).toBe(401);
  expect(await startedBy({})).toBe(401);
});

test("the dashboard's sign-ins open nothing but its own entrance", async () => {
  await publishKeys();
  const headers = { "cf-access-jwt-assertion": await tokenFor(HQ) };
  const entrance = new ConnectaApi(createExecutionContext(), live);
  expect((await entrance.fetch(withHeaders(headers))).status).toBe(401);
  expect((await worker.fetch(new Request(`${live.APP_ORIGIN}/api/me`, { headers }), live)).status).toBe(401);
  for (const path of ["/", "/agent/mcp", "/api/artifacts", "/hq", "/hq/artifacts/", "/hq/docs"]) {
    expect((await askHq(path, headers)).status).toBe(404);
  }
});

test("without an audience for the dashboard, only Connecta's people and agents get in", async () => {
  const options = { teamDomain: TEAM, keys: async () => ({ kind: "key", key: keys.publicKey }) as const };
  const entrance = personOrAgentIdentity({ ...options, audience: ["", CONNECTA] });
  expect((await entrance(person(await tokenFor(CONNECTA)))).ok).toBe(true);
  expect(await entrance(person(await tokenFor(HQ)))).toEqual(REFUSED);
  expect(await entrance(person(await tokenFor("")))).toEqual(REFUSED);
});
