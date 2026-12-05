import { gql } from "@apollo/client";

export const GET_SESSION = gql`
  query getSession {
    getSession {
      role
      pid
    }
  }
`;
