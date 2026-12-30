import { deploymentVerifier, type OAuthTokenVerifier } from "@byo/core/auth";

import { auth } from "./auth";

export { createOAuthVerifier, type OAuthTokenVerifier } from "@byo/core/auth";

/** Verifies a token issued by this deployment, for one of this deployment's MCP endpoints. */
export const verifyOAuthToken: OAuthTokenVerifier = deploymentVerifier(auth);
