import { useQuery } from "@apollo/client";
import { GET_SESSION } from "../gql/sessionRequests";
import { ADMIN, PARTICIPANT, RELIEF } from "../constants/roles";

export type Session =
  | { role: typeof ADMIN | typeof RELIEF; pid: null }
  | { role: typeof PARTICIPANT; pid: number };

type SessionState =
  | { status: "loading" }
  | { status: "error"; message: string }
  // session is null when there is no valid session with one of the allowed roles
  | { status: "done"; session: Session | null };

function parseSession(raw: unknown): Session | null {
  if (raw === null) return null;
  const { role, pid } = raw as { role: unknown; pid: unknown };
  if ((role === ADMIN || role === RELIEF) && pid === null) return { role, pid };
  if (role === PARTICIPANT && Number.isInteger(pid)) {
    return { role, pid: pid as number };
  }
  throw new Error(`unexpected session from server: ${JSON.stringify(raw)}`);
}

// Asks the backend who the stored token belongs to. The backend is the only
// place tokens are verified; the frontend never inspects them itself.
export default function useSession(
  allowedRoles: Session["role"][]
): SessionState {
  // no-cache: a sign-out or sign-in must never be answered from a stale result
  const { loading, error, data } = useQuery(GET_SESSION, {
    fetchPolicy: "no-cache",
  });

  if (loading) return { status: "loading" };
  if (error) return { status: "error", message: error.message };
  if (!data || data.getSession === undefined) {
    return { status: "error", message: "session data is missing" };
  }

  let session: Session | null;
  try {
    session = parseSession(data.getSession);
  } catch (err) {
    return { status: "error", message: (err as Error).message };
  }
  if (session !== null && !allowedRoles.includes(session.role)) {
    session = null;
  }
  return { status: "done", session };
}
