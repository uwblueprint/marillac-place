import { Participant } from "@prisma/client";
import * as ROLES from "../../constants/roles";
import { LOGIN } from "../../constants/systemBadges";
import db from "../../prisma";
import { updateBadgeLevelProgress } from "../../utils/badgeUtils";
import { getEndOfDay, getStartOfDay } from "../../utils/dateUtils";
import { signSession } from "../../utils/authUtils";

type LoginResponse = {
  token: string;
};

const loginResolver = {
  Mutation: {
    adminLogin: async (
      _parent: undefined,
      {
        role,
        password,
      }: {
        role: string;
        password: string;
      }
    ): Promise<LoginResponse> => {
      if (role !== ROLES.ADMIN && role !== ROLES.RELIEF)
        throw new Error("invalid role");

      let expectedPassword: string = process.env.ADMIN_STAFF_PASSWORD ?? "";
      if (role === ROLES.RELIEF) {
        expectedPassword = process.env.RELIEF_STAFF_PASSWORD ?? "";
      }
      if (expectedPassword === "") throw new Error("password unset");

      const validPassword: boolean = password === expectedPassword;
      if (!validPassword) throw new Error("incorrect password");

      return { token: signSession({ role, pid: null }) };
    },
    participantLogin: async (
      _parent: undefined,
      {
        pid,
        password,
      }: {
        pid: number;
        password: string;
      }
    ): Promise<LoginResponse> => {
      const participant: Participant | null = await db.participant.findUnique({
        where: {
          pid,
          OR: [
            { departure: null },
            { departure: { gt: getEndOfDay(new Date()) } },
          ],
        },
      });

      if (!participant) throw new Error("participant not found");

      const validPassword: boolean = password === participant.password;
      if (!validPassword) throw new Error("incorrect password");

      // signed before recording the login, so a signing failure records nothing
      const token = signSession({ role: ROLES.PARTICIPANT, pid });

      const loggedInToday = await db.loginHistory.findFirst({
        where: {
          pid,
          date: {
            gte: getStartOfDay(new Date()),
            lte: getEndOfDay(new Date()),
          },
        },
      });
      if (!loggedInToday) {
        await updateBadgeLevelProgress(LOGIN, pid, 1);
      }

      await db.loginHistory.create({ data: { pid } });

      return { token };
    },
  },
};

export default loginResolver;
