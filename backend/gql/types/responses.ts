import { gql } from "apollo-server-express";

const responses = gql`
  type LoginResponse {
    token: String!
  }

  type Session {
    role: String!
    pid: Int
  }

  type GetWeeklyEarningsResponse {
    SUNDAY: Int!
    MONDAY: Int!
    TUESDAY: Int!
    WEDNESDAY: Int!
    THURSDAY: Int!
    FRIDAY: Int!
    SATURDAY: Int!
  }
`;

export default responses;
