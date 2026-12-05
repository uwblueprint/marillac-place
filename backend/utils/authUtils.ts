import jwt, { JsonWebTokenError } from "jsonwebtoken";
import * as ROLES from "../constants/roles";

export type Session =
  | { role: typeof ROLES.ADMIN | typeof ROLES.RELIEF; pid: null }
  | { role: typeof ROLES.PARTICIPANT; pid: number };

const SESSION_DURATION = "12h";

// The client sent a token we can't accept (missing, malformed, expired, or
// signed with another key). Callers treat this as "not logged in". Any other
// error from this module is a server-side problem and should surface.
export class InvalidTokenError extends Error {}

// Server-side problems are logged in full here, and clients only get a
// generic message, so configuration details never reach the browser.
function serverAuthError(detail: string): Error {
  console.error(`auth: ${detail}`);
  return new Error("authentication failed on the server");
}

export function getJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw serverAuthError("JWT_SECRET is not set");
  return secret;
}

// The only place session tokens are created; verifyToken is the only place
// they are read. Keep the two in step.
export function signSession(session: Session): string {
  const payload =
    session.role === ROLES.PARTICIPANT
      ? { role: session.role, pid: session.pid }
      : { role: session.role };
  return jwt.sign(payload, getJwtSecret(), {
    algorithm: "HS256",
    expiresIn: SESSION_DURATION,
  });
}

export function getBearerToken(authHeader: string | undefined): string | null {
  if (authHeader === undefined || authHeader === "") return null;
  const match = /^Bearer (\S+)$/.exec(authHeader);
  if (!match) throw new InvalidTokenError("malformed authorization header");
  return match[1];
}

export function verifyToken(token: string): Session {
  const secret = getJwtSecret();

  let payload: string | jwt.JwtPayload;
  try {
    payload = jwt.verify(token, secret, { algorithms: ["HS256"] });
  } catch (err) {
    // TokenExpiredError and NotBeforeError both extend JsonWebTokenError
    if (err instanceof JsonWebTokenError) {
      throw new InvalidTokenError(err.message);
    }
    throw serverAuthError(`token verification failed: ${String(err)}`);
  }

  // Only signSession holds the key, so a validly signed token with an
  // unexpected shape means the signing side is broken, not that the client is.
  if (typeof payload === "string") {
    throw serverAuthError("token payload is not an object");
  }
  const { role, pid } = payload;
  switch (role) {
    case ROLES.ADMIN:
    case ROLES.RELIEF:
      if (pid !== undefined) {
        throw serverAuthError(`${role} token must not have pid`);
      }
      return { role, pid: null };
    case ROLES.PARTICIPANT:
      if (!Number.isInteger(pid)) {
        throw serverAuthError("participant token must have an integer pid");
      }
      return { role, pid };
    default:
      throw serverAuthError(`token has unknown role: ${String(role)}`);
  }
}

// Returns null when the request has no usable session (no token, or a token
// we reject). Throws only for server-side problems.
export function getSessionFromHeader(
  authHeader: string | undefined
): Session | null {
  try {
    const token = getBearerToken(authHeader);
    if (token === null) return null;
    return verifyToken(token);
  } catch (err) {
    if (err instanceof InvalidTokenError) return null;
    throw err;
  }
}
