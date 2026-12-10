import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  hashPassword,
  hashPlaintextParticipantPasswords,
  verifyPassword,
} from "../utils/passwordUtils";

describe("verifyPassword", () => {
  it("accepts the right password and rejects others", async () => {
    const hash = await hashPassword("correct horse");
    assert.equal(await verifyPassword("correct horse", hash), true);
    assert.equal(await verifyPassword("wrong horse", hash), false);
    assert.equal(await verifyPassword("", hash), false);
  });

  it("never matches a plain text value stored in place of a hash", async () => {
    assert.equal(await verifyPassword("abc123", "abc123"), false);
  });
});

describe("hashPlaintextParticipantPasswords", () => {
  it("hashes plain text rows only and can be re-run safely", async () => {
    const existingHash = await hashPassword("already");
    const rows = new Map<number, string>([
      [1, "plain-one"],
      [2, existingHash],
      [3, "plain-three"],
      [4, ""],
    ]);
    const store = {
      participant: {
        findMany: async () =>
          [...rows].map(([pid, password]) => ({ pid, password })),
        update: async ({
          where,
          data,
        }: {
          where: { pid: number };
          data: { password: string };
        }) => {
          rows.set(where.pid, data.password);
        },
      },
    };

    assert.equal(await hashPlaintextParticipantPasswords(store), 2);
    assert.equal(rows.get(2), existingHash);
    assert.equal(rows.get(4), "");
    assert.equal(await verifyPassword("plain-one", rows.get(1) ?? ""), true);
    assert.equal(await verifyPassword("plain-three", rows.get(3) ?? ""), true);

    assert.equal(await hashPlaintextParticipantPasswords(store), 0);
  });
});
