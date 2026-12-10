import bcrypt from "bcryptjs";

const SALT_ROUNDS = 10;
const BCRYPT_HASH = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;

export const isPasswordHash = (value: string): boolean =>
  BCRYPT_HASH.test(value);

export const hashPassword = async (password: string): Promise<string> => {
  if (!password) throw new Error("password cannot be empty");
  return bcrypt.hash(password, SALT_ROUNDS);
};

export const verifyPassword = async (
  password: string,
  hash: string
): Promise<boolean> => {
  if (!password || !isPasswordHash(hash)) return false;
  return bcrypt.compare(password, hash);
};

type ParticipantPasswordStore = {
  participant: {
    findMany: (args: {
      select: { pid: true; password: true };
    }) => Promise<{ pid: number; password: string }[]>;
    update: (args: {
      where: { pid: number };
      data: { password: string };
    }) => Promise<unknown>;
  };
};

// Hashes any participant passwords still stored as plain text, skipping already
// hashed rows
export const hashPlaintextParticipantPasswords = async (
  store: ParticipantPasswordStore
): Promise<number> => {
  const participants = await store.participant.findMany({
    select: { pid: true, password: true },
  });
  const plaintext = participants.filter(
    (p) => p.password && !isPasswordHash(p.password)
  );

  await Promise.all(
    plaintext.map(async (p) =>
      store.participant.update({
        where: { pid: p.pid },
        data: { password: await hashPassword(p.password) },
      })
    )
  );
  return plaintext.length;
};
