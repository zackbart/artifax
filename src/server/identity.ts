import { accessTokenFromRequest, createAccessVerifier } from "@zackbart/edge-auth";

export type Identify = (request: Request) => Promise<{ readonly email: string } | null>;

export const accessIdentity = (options: { readonly teamDomain: string; readonly audience: string }): Identify => {
  const verifier = createAccessVerifier(options);
  return async (request) => {
    const result = await verifier.verify(accessTokenFromRequest(request));
    if (result.ok) return result.identity.kind === "user" ? { email: result.identity.email } : null;
    if (result.reason === "keys_unavailable") throw new Error("Cloudflare Access keys are unavailable");
    return null;
  };
};
