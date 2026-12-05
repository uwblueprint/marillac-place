import { useEffect } from "react";
import { useQuery } from "@apollo/client";
import { GET_SESSION } from "../gql/sessionRequests";

export type Session = {
  role: string;
  pid: number | null;
};

type SessionState =
  | { status: "loading" }
  | { status: "error"; message: string }
  // session is null when there is no token or the backend rejected it
  | { status: "done"; session: Session | null };

// Asks the backend who the stored token belongs to. The backend is the only
// place tokens are verified; the frontend never inspects them itself.
export default function useSession(): SessionState {
  // no-cache: a sign-out or sign-in must never be answered from a stale result
  const { loading, error, data } = useQuery(GET_SESSION, {
    fetchPolicy: "no-cache",
  });

  const rejected = !loading && !error && data && data.getSession === null;
  useEffect(() => {
    if (rejected) localStorage.removeItem("token");
  }, [rejected]);

  if (loading) return { status: "loading" };
  if (error) return { status: "error", message: error.message };
  if (!data || data.getSession === undefined) {
    return { status: "error", message: "session data is missing" };
  }
  return { status: "done", session: data.getSession };
}
