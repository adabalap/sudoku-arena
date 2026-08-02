import { OAuth2Client } from "google-auth-library";
import { config } from "../config";

const client = new OAuth2Client(config.google.clientId);

export interface GoogleProfile {
  sub: string;
  email: string;
  name: string;
  picture?: string;
  email_verified?: boolean;
}

/**
 * Verifies a Google ID token (as returned by Google Identity Services `credential`
 * response on the frontend) and returns the verified profile. Throws if invalid.
 */
export async function verifyGoogleIdToken(
  idToken: string
): Promise<GoogleProfile> {
  const ticket = await client.verifyIdToken({
    idToken,
    audience: config.google.clientId,
  });
  const payload = ticket.getPayload();
  if (!payload || !payload.sub || !payload.email) {
    throw new Error("Invalid Google token payload");
  }
  if (payload.email_verified === false) {
    throw new Error("Google email not verified");
  }
  return {
    sub: payload.sub,
    email: payload.email.toLowerCase(),
    name: payload.name ?? payload.email,
    picture: payload.picture,
    email_verified: payload.email_verified,
  };
}
