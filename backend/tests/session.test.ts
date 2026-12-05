import assert from "assert";
import jwt from "jsonwebtoken";
import { graphql, GraphQLResolveInfo } from "graphql";
import * as ROLES from "../constants/roles";
import {
  getBearerToken,
  getSessionFromHeader,
  InvalidTokenError,
  Session,
  signSession,
} from "../utils/authUtils";

const SECRET = "test-jwt-secret";
const OTHER_SECRET = "some-other-secret";
const PID = 7;

process.env.JWT_SECRET = SECRET;

let failures = 0;
async function check(name: string, fn: () => unknown): Promise<void> {
  try {
    await fn();
    console.log(`  \x1b[32m✓\x1b[0m ${name}`);
  } catch (err) {
    failures += 1;
    console.log(`  \x1b[31m✗ ${name}\x1b[0m\n    ${(err as Error).message}`);
  }
}

type Check = [string, () => unknown];

// Runs checks one after another so their output stays in order.
function checkAll(checks: Check[]): Promise<void> {
  return checks.reduce<Promise<void>>(
    (previous, [name, fn]) => previous.then(() => check(name, fn)),
    Promise.resolve()
  );
}

function sign(
  payload: string | object,
  options: jwt.SignOptions = {},
  secret = SECRET
): string {
  return jwt.sign(payload, secret, { expiresIn: "1h", ...options });
}

function base64url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function bearer(token: string): string {
  return `Bearer ${token}`;
}

const nowSeconds = Math.floor(Date.now() / 1000);
const adminToken = sign({ role: ROLES.ADMIN });
const reliefToken = sign({ role: ROLES.RELIEF });
const participantToken = sign({ role: ROLES.PARTICIPANT, pid: PID });

async function testGetBearerToken(): Promise<void> {
  console.log("getBearerToken");
  const absent: [string, string | undefined][] = [
    ["no header", undefined],
    ["empty header (what the frontend sends with no token)", ""],
  ];
  await checkAll(
    absent.map(
      ([name, header]): Check => [
        `${name} → null`,
        () => {
          assert.strictEqual(getBearerToken(header), null);
        },
      ]
    )
  );
  await check("'Bearer <token>' → token", () => {
    assert.strictEqual(getBearerToken("Bearer abc.def.ghi"), "abc.def.ghi");
  });
  const malformed = [
    "Bearer",
    "Bearer ",
    "bearer abc",
    "Basic abc",
    "abc",
    "Bearer  abc",
    "Bearer abc def",
    " Bearer abc",
    "Bearer abc ",
  ];
  await checkAll(
    malformed.map(
      (header): Check => [
        `${JSON.stringify(header)} → InvalidTokenError`,
        () => {
          assert.throws(() => getBearerToken(header), InvalidTokenError);
        },
      ]
    )
  );
}

async function testValidSessions(): Promise<void> {
  console.log("getSessionFromHeader: valid tokens");
  const cases: [string, string, Session][] = [
    ["admin", adminToken, { role: ROLES.ADMIN, pid: null }],
    ["relief", reliefToken, { role: ROLES.RELIEF, pid: null }],
    ["participant", participantToken, { role: ROLES.PARTICIPANT, pid: PID }],
  ];
  await checkAll(
    cases.map(
      ([name, token, expected]): Check => [
        `${name} → ${JSON.stringify(expected)}`,
        () => {
          assert.deepStrictEqual(getSessionFromHeader(bearer(token)), expected);
        },
      ]
    )
  );
}

async function testRejectedTokens(): Promise<void> {
  console.log("getSessionFromHeader: rejected tokens → null");
  const [header, payload, signature] = participantToken.split(".");
  const cases: [string, string | undefined][] = [
    ["no header", undefined],
    ["empty header", ""],
    ["malformed header", "Token abc"],
    ["not a JWT", bearer("not-a-jwt")],
    [
      "expired",
      bearer(
        // expired a minute ago
        sign({ role: ROLES.ADMIN }, { expiresIn: -60 })
      ),
    ],
    [
      "not yet valid (nbf in the future)",
      bearer(
        sign(
          { role: ROLES.ADMIN },
          {
            notBefore: "1h",
          }
        )
      ),
    ],
    [
      "signed with a different secret",
      bearer(sign({ role: ROLES.ADMIN }, {}, OTHER_SECRET)),
    ],
    [
      "unsigned (alg: none)",
      bearer(
        `${base64url({ alg: "none", typ: "JWT" })}.${base64url({
          role: ROLES.ADMIN,
        })}.`
      ),
    ],
    [
      "same secret but HS512 (algorithm is pinned)",
      bearer(sign({ role: ROLES.ADMIN }, { algorithm: "HS512" })),
    ],
    [
      "payload swapped to admin, signature kept",
      bearer(
        `${header}.${base64url({
          role: ROLES.ADMIN,
          iat: nowSeconds,
        })}.${signature}`
      ),
    ],
    [
      "participant pid changed, signature kept",
      bearer(
        `${header}.${base64url({
          ...JSON.parse(Buffer.from(payload, "base64url").toString()),
          pid: PID + 1,
        })}.${signature}`
      ),
    ],
    ["signature stripped", bearer(`${header}.${payload}.`)],
  ];
  await checkAll(
    cases.map(
      ([name, authHeader]): Check => [
        name,
        () => {
          assert.strictEqual(getSessionFromHeader(authHeader), null);
        },
      ]
    )
  );
}

const SERVER_AUTH_MESSAGE = "authentication failed on the server";

// Runs fn with console.error captured, so server-side detail can be checked
// without cluttering the test output.
async function captureErrorLog<T>(
  fn: () => T | Promise<T>
): Promise<{ result: T; logged: string }> {
  const lines: string[] = [];
  const original = console.error;
  console.error = (...parts: unknown[]) => {
    lines.push(parts.map(String).join(" "));
  };
  try {
    const result = await fn();
    return { result, logged: lines.join("\n") };
  } finally {
    console.error = original;
  }
}

// A server-side problem reaches the client only as the generic message; the
// detail goes to the server log.
async function assertServerAuthError(
  fn: () => unknown,
  detail: RegExp
): Promise<void> {
  const { result: thrown, logged } = await captureErrorLog(async () => {
    try {
      await fn();
    } catch (err) {
      return err;
    }
    return undefined;
  });
  assert.ok(thrown instanceof Error, "expected an error to be thrown");
  assert.ok(
    !(thrown instanceof InvalidTokenError),
    "must not read as signed-out"
  );
  assert.strictEqual(thrown.message, SERVER_AUTH_MESSAGE);
  assert.match(logged, detail);
}

// Restores the secret only after fn (and any promise it returns) settles.
async function withJwtSecret<T>(
  value: string | undefined,
  fn: () => T | Promise<T>
): Promise<T> {
  if (value === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = value;
  try {
    return await fn();
  } finally {
    process.env.JWT_SECRET = SECRET;
  }
}

async function testServerSideErrors(): Promise<void> {
  console.log("server-side problems: generic message to client, detail logged");
  const badlyShaped: [string, string | object, RegExp][] = [
    ["unknown role", { role: "superuser" }, /unknown role: superuser/],
    ["missing role", { pid: PID }, /unknown role: undefined/],
    ["participant without pid", { role: ROLES.PARTICIPANT }, /integer pid/],
    [
      "participant with string pid",
      { role: ROLES.PARTICIPANT, pid: "7" },
      /integer pid/,
    ],
    [
      "participant with fractional pid",
      { role: ROLES.PARTICIPANT, pid: 7.5 },
      /integer pid/,
    ],
    ["admin with pid", { role: ROLES.ADMIN, pid: PID }, /must not have pid/],
    ["relief with pid", { role: ROLES.RELIEF, pid: PID }, /must not have pid/],
    ["string payload", "just a string", /not an object/],
  ];
  await checkAll(
    badlyShaped.map(
      ([name, payload, detail]): Check => [
        `validly signed, ${name}`,
        () =>
          assertServerAuthError(
            () =>
              getSessionFromHeader(
                bearer(
                  typeof payload === "string"
                    ? jwt.sign(payload, SECRET)
                    : sign(payload)
                )
              ),
            detail
          ),
      ]
    )
  );
  const secretValues = [
    ["unset", undefined],
    ["empty", ""],
  ] as const;
  await checkAll(
    secretValues.flatMap(([name, value]): Check[] => [
      [
        `JWT_SECRET ${name}: checking a session`,
        () =>
          assertServerAuthError(
            () =>
              withJwtSecret(value, () =>
                getSessionFromHeader(bearer(adminToken))
              ),
            /JWT_SECRET is not set/
          ),
      ],
      [
        `JWT_SECRET ${name}: signing a session`,
        () =>
          assertServerAuthError(
            () =>
              withJwtSecret(value, () =>
                signSession({ role: ROLES.ADMIN, pid: null })
              ),
            /JWT_SECRET is not set/
          ),
      ],
    ])
  );
}

async function testGetSessionQuery(): Promise<void> {
  console.log("getSession query (through the real schema)");
  const { default: getSchema } = await import("../gql/schema");
  const schema = getSchema();
  const query = "{ getSession { role pid } }";
  const runQuery = (authorization?: string) =>
    graphql({
      schema,
      source: query,
      contextValue: { req: { headers: { authorization } } },
    });

  const cases: [string, string | undefined, unknown][] = [
    ["no token", undefined, null],
    ["admin", bearer(adminToken), { role: ROLES.ADMIN, pid: null }],
    ["relief", bearer(reliefToken), { role: ROLES.RELIEF, pid: null }],
    [
      "participant",
      bearer(participantToken),
      { role: ROLES.PARTICIPANT, pid: PID },
    ],
    [
      "wrong secret",
      bearer(sign({ role: ROLES.ADMIN }, {}, OTHER_SECRET)),
      null,
    ],
  ];
  await checkAll(
    cases.map(
      ([name, authorization, expected]): Check => [
        `${name} → ${JSON.stringify(expected)}`,
        async () => {
          const result = await runQuery(authorization);
          assert.strictEqual(result.errors, undefined);
          assert.deepStrictEqual(
            JSON.parse(JSON.stringify(result.data?.getSession)),
            expected
          );
        },
      ]
    )
  );
  const serverProblems: [string, () => Promise<unknown>][] = [
    [
      "badly shaped signed token",
      () => runQuery(bearer(sign({ role: "superuser" }))),
    ],
    [
      "JWT_SECRET unset",
      () => withJwtSecret(undefined, () => runQuery(bearer(adminToken))),
    ],
  ];
  await checkAll(
    serverProblems.map(
      ([name, fn]): Check => [
        `${name} → generic GraphQL error, not null`,
        async () => {
          const { result } = await captureErrorLog(fn);
          const { errors, data } = result as Awaited<
            ReturnType<typeof runQuery>
          >;
          assert.strictEqual(errors?.length, 1);
          assert.strictEqual(errors[0].message, SERVER_AUTH_MESSAGE);
          assert.strictEqual(data?.getSession, null);
        },
      ]
    )
  );
}

async function testSignedSessionsRoundTrip(): Promise<void> {
  console.log("tokens we issue are tokens we accept");
  const sessions: Session[] = [
    { role: ROLES.ADMIN, pid: null },
    { role: ROLES.RELIEF, pid: null },
    { role: ROLES.PARTICIPANT, pid: PID },
  ];
  await checkAll(
    sessions.map(
      (session): Check => [
        `signSession(${JSON.stringify(session)}) round-trips`,
        () => {
          const token = signSession(session);
          assert.deepStrictEqual(getSessionFromHeader(bearer(token)), session);
        },
      ]
    )
  );

  // participantLogin needs the database; it builds its token with the same
  // typed signSession call, so the compiler holds it to the Session shape.
  const { default: loginResolver } = await import(
    "../gql/resolvers/loginResolver"
  );
  const passwords = {
    [ROLES.ADMIN]: "admin-test-password",
    [ROLES.RELIEF]: "relief-test-password",
  };
  process.env.ADMIN_STAFF_PASSWORD = passwords[ROLES.ADMIN];
  process.env.RELIEF_STAFF_PASSWORD = passwords[ROLES.RELIEF];
  await checkAll(
    ([ROLES.ADMIN, ROLES.RELIEF] as const).map(
      (role): Check => [
        `adminLogin as ${role} → accepted ${role} session`,
        async () => {
          const { token } = await loginResolver.Mutation.adminLogin(undefined, {
            role,
            password: passwords[role],
          });
          assert.deepStrictEqual(getSessionFromHeader(bearer(token)), {
            role,
            pid: null,
          });
        },
      ]
    )
  );
}

async function runMiddlewareChecks(): Promise<void> {
  const { default: getMiddleware } = await import("../gql/middleware");
  const { Query } = getMiddleware();
  const RESOLVED = "resolved";
  const resolve = async () => RESOLVED;
  const info = {} as GraphQLResolveInfo;
  const call = (
    field: keyof typeof Query,
    authorization: string | undefined,
    args: Record<string, unknown> = {}
  ) =>
    Query[field](
      resolve,
      undefined,
      args,
      { req: { headers: { authorization } } },
      info
    );

  // getNotes: admin + relief. getReportRecipients: admin only.
  // getEarningGoal: admin + relief + participant (own pid only).
  const allowed: [string, () => Promise<unknown>][] = [
    ["admin → getNotes", () => call("getNotes", bearer(adminToken))],
    ["relief → getNotes", () => call("getNotes", bearer(reliefToken))],
    [
      "admin → getReportRecipients",
      () => call("getReportRecipients", bearer(adminToken)),
    ],
    [
      "participant → own getEarningGoal",
      () => call("getEarningGoal", bearer(participantToken), { pid: PID }),
    ],
    [
      "admin → any participant's getEarningGoal",
      () => call("getEarningGoal", bearer(adminToken), { pid: PID + 1 }),
    ],
  ];
  await checkAll(
    allowed.map(
      ([name, fn]): Check => [
        `allows ${name}`,
        async () => {
          assert.strictEqual(await fn(), RESOLVED);
        },
      ]
    )
  );

  const denied: [string, () => Promise<unknown>, RegExp][] = [
    [
      "no token",
      () => call("getNotes", undefined),
      /missing, invalid or expired token/,
    ],
    [
      "token signed with another secret",
      () =>
        call("getNotes", bearer(sign({ role: ROLES.ADMIN }, {}, OTHER_SECRET))),
      /missing, invalid or expired token/,
    ],
    [
      "relief → admin-only getReportRecipients",
      () => call("getReportRecipients", bearer(reliefToken)),
      /request is not authorized/,
    ],
    [
      "participant → staff-only getNotes",
      () => call("getNotes", bearer(participantToken)),
      /request is not authorized/,
    ],
    [
      "participant → another participant's getEarningGoal",
      () => call("getEarningGoal", bearer(participantToken), { pid: PID + 1 }),
      /participant is not authenticated/,
    ],
    [
      "participant → getEarningGoal without pid",
      () => call("getEarningGoal", bearer(participantToken)),
      /participant is not authenticated/,
    ],
  ];
  await checkAll(
    denied.map(
      ([name, fn, message]): Check => [
        `denies ${name}`,
        async () => {
          await assert.rejects(fn, message);
        },
      ]
    )
  );
  await check(
    "denies with the generic message when JWT_SECRET is unset",
    async () => {
      const { result } = await captureErrorLog(() =>
        withJwtSecret(undefined, () =>
          call("getNotes", bearer(adminToken)).then(
            () => assert.fail("expected a rejection"),
            (err: Error) => err
          )
        )
      );
      assert.strictEqual((result as Error).message, SERVER_AUTH_MESSAGE);
    }
  );
}

async function testMiddleware(): Promise<void> {
  console.log("auth middleware (NODE_ENV=production)");
  const previousNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    await runMiddlewareChecks();
  } finally {
    process.env.NODE_ENV = previousNodeEnv;
  }
}

async function run(): Promise<void> {
  await testGetBearerToken();
  await testValidSessions();
  await testRejectedTokens();
  await testServerSideErrors();
  await testGetSessionQuery();
  await testSignedSessionsRoundTrip();
  await testMiddleware();

  const { default: db } = await import("../prisma");
  await db.$disconnect();
}

run()
  .then(() => {
    if (failures > 0) {
      console.error(`\x1b[31m${failures} session test(s) failed\x1b[0m`);
      process.exit(1);
    }
    console.log("\x1b[32msession tests passed\x1b[0m");
  })
  .catch((err: Error) => {
    console.error(err);
    process.exit(1);
  });
