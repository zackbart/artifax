import { accessTokenFromRequest, type AccessVerifierOptions, createAccessVerifier } from "@zackbart/edge-auth";

type SignIn = { readonly ok: true; readonly author: string } | { readonly ok: false; readonly status: 401 | 503 };

export type Identify = (request: Request) => Promise<SignIn>;

type AccessOptions = Pick<AccessVerifierOptions, "keys"> & {
  readonly teamDomain: string;
  readonly audience: string;
};

const AGENT = /^Bearer (agent:[a-zA-Z0-9_-]{1,120})$/;
const REFUSED = { ok: false, status: 401 } as const;

export const accessIdentity = (options: AccessOptions): Identify => {
  if (!options.teamDomain || !options.audience) throw new Error("Set the Cloudflare Access team domain and audience");
  const verifier = createAccessVerifier(options);
  return async (request) => {
    const result = await verifier.verify(accessTokenFromRequest(request));
    if (!result.ok) return result.reason === "keys_unavailable" ? { ok: false, status: 503 } : REFUSED;
    return result.identity.kind === "user" ? { ok: true, author: result.identity.email } : REFUSED;
  };
};

export const connectaIdentity = (options: AccessOptions): Identify => {
  const identifyPerson = accessIdentity(options);
  return async (request) => {
    const authorization = request.headers.get("authorization");
    if (request.headers.has("cf-access-jwt-assertion")) {
      return authorization === null ? identifyPerson(request) : REFUSED;
    }
    const author = AGENT.exec(authorization ?? "")?.[1];
    return author === undefined ? REFUSED : { ok: true, author };
  };
};
