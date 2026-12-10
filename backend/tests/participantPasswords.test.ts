import { afterEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import { ObjectTypeDefinitionNode } from "graphql";
import db from "../prisma";
import models from "../gql/types/models";
import loginResolver from "../gql/resolvers/loginResolver";
import participantResolver from "../gql/resolvers/participantResolver";
import { hashPassword, verifyPassword } from "../utils/passwordUtils";

// Replace Prisma model methods with stubs for one test; restored afterwards.
const originals: [any, string, unknown][] = [];
const stub = (target: any, method: string, impl: unknown) => {
  originals.push([target, method, target[method]]);
  // eslint-disable-next-line no-param-reassign
  target[method] = impl;
};
afterEach(() => {
  originals.reverse().forEach(([target, method, original]) => {
    // eslint-disable-next-line no-param-reassign
    target[method] = original;
  });
  originals.length = 0;
});

const { createParticipant, updateParticipant } = participantResolver.Mutation;
const { participantLogin } = loginResolver.Mutation;

describe("participant passwords", () => {
  it("createParticipant stores a hash, not the password", async () => {
    let stored: any;
    stub(db.participant, "findUnique", async () => null);
    stub(db.participant, "findFirst", async () => null);
    stub(db.participant, "create", async ({ data }: any) => {
      stored = data;
      return data;
    });
    stub(db.badgeLevelProgress, "create", async () => ({}));
    stub(db.task, "findMany", async () => []);

    await createParticipant(undefined, {
      pid: 500,
      password: "s3cret",
      room: 1,
      arrival: new Date(Date.now() - 1000).toISOString(),
    });

    assert.notEqual(stored.password, "s3cret");
    assert.equal(await verifyPassword("s3cret", stored.password), true);
  });

  it("createParticipant rejects an empty password", async () => {
    stub(db.participant, "findUnique", async () => null);
    await assert.rejects(
      createParticipant(undefined, {
        pid: 500,
        password: "",
        room: 1,
        arrival: new Date(Date.now() - 1000).toISOString(),
      }),
      /password cannot be empty/
    );
  });

  it("updateParticipant hashes a new password", async () => {
    let updates: any;
    stub(db.participant, "update", async ({ data }: any) => {
      updates = data;
      return data;
    });

    await updateParticipant(undefined, { pid: 500, password: "n3w" });

    assert.notEqual(updates.password, "n3w");
    assert.equal(await verifyPassword("n3w", updates.password), true);
  });

  it("updateParticipant leaves the password alone when none is given", async () => {
    let updates: any;
    stub(db.participant, "update", async ({ data }: any) => {
      updates = data;
      return data;
    });

    await updateParticipant(undefined, { pid: 500, room: 2 });

    assert.equal("password" in updates, false);
  });

  describe("participantLogin", () => {
    const stubParticipant = async (password: string) => {
      stub(db.participant, "findUnique", async () => ({ pid: 500, password }));
      stub(db.loginHistory, "findFirst", async () => ({}));
      stub(db.loginHistory, "create", async () => ({}));
    };
    process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";

    it("accepts the right password against the stored hash", async () => {
      await stubParticipant(await hashPassword("letmein"));
      const { token } = await participantLogin(undefined, {
        pid: 500,
        password: "letmein",
      });
      assert.ok(token);
    });

    it("rejects the wrong password", async () => {
      await stubParticipant(await hashPassword("letmein"));
      await assert.rejects(
        participantLogin(undefined, { pid: 500, password: "nope" }),
        /incorrect password/
      );
    });
  });

  it("the GraphQL Participant type does not expose password", () => {
    const participantType = models.definitions.find(
      (d): d is ObjectTypeDefinitionNode =>
        d.kind === "ObjectTypeDefinition" && d.name.value === "Participant"
    );
    assert.ok(participantType);
    const fields = participantType.fields?.map((f) => f.name.value) ?? [];
    assert.ok(fields.includes("pid"));
    assert.equal(fields.includes("password"), false);
  });
});
