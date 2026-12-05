import { getSessionFromHeader, Session } from "../../utils/authUtils";

type Context = { req: { headers: { authorization?: string } } };

const sessionResolver = {
  Query: {
    getSession: (
      _parent: undefined,
      _args: Record<string, never>,
      context: Context
    ): Session | null =>
      getSessionFromHeader(context.req.headers.authorization),
  },
};

export default sessionResolver;
