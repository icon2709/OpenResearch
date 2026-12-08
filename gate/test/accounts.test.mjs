import assert from "node:assert/strict";
import test from "node:test";
import { Accounts, monthOf } from "../src/accounts.mjs";
import { MemoryStore } from "../src/store-memory.mjs";

const setup = (now = () => new Date("2026-12-08T03:00:00Z")) => new Accounts({ store: new MemoryStore(), now });
const song = { name: "송박사", email: "Song@Example.org ", password: "correct horse 9" };

const rejects = (promise, code) => assert.rejects(promise, (error) => error.code === code);

test("a new member waits for approval and cannot use Claude until then", async () => {
  const accounts = setup();
  const { member } = await accounts.signup(song);
  assert.equal(member.status, "pending");
  assert.equal(member.email, "song@example.org");
  const { token } = await accounts.login({ email: "song@example.org", password: song.password });
  assert.equal((await accounts.me(token)).status, "pending");
  await rejects(accounts.authorizeRelay(token), "pending");

  await accounts.act(member.id, "approve");
  assert.equal((await accounts.authorizeRelay(token)).id, member.id);
});

test("sign-up checks its fields and refuses a second account on the same email", async () => {
  const accounts = setup();
  await rejects(accounts.signup({ ...song, email: "not-an-email" }), "bad_email");
  await rejects(accounts.signup({ ...song, password: "short" }), "weak_password");
  await rejects(accounts.signup({ ...song, name: "  " }), "missing_name");
  await accounts.signup(song);
  await rejects(accounts.signup({ ...song, email: "song@example.org" }), "email_taken");
});

test("a wrong password or unknown email gives the same answer, and passwords are not stored", async () => {
  const accounts = setup();
  await accounts.signup(song);
  await rejects(accounts.login({ email: song.email, password: "wrong password" }), "bad_login");
  await rejects(accounts.login({ email: "nobody@example.org", password: song.password }), "bad_login");
  const stored = JSON.stringify([...accounts.store.items.values()]);
  assert.ok(!stored.includes(song.password));
});

test("tokens are stored only as hashes and stop working after logout", async () => {
  const accounts = setup();
  await accounts.signup(song);
  const { token } = await accounts.login(song);
  assert.ok(!JSON.stringify([...accounts.store.items.keys()]).includes(token));
  await accounts.logout(token);
  await rejects(accounts.me(token), "unauthenticated");
  await rejects(accounts.me("plm_made_up"), "unauthenticated");
});

test("the monthly cap stops Claude once this month's cost reaches it, and a new month starts fresh", async () => {
  let clock = new Date("2026-12-31T14:00:00Z"); // 23:00 in Korea
  const accounts = setup(() => clock);
  const { member } = await accounts.signup(song);
  await accounts.act(member.id, "approve");
  const { token } = await accounts.login(song);
  assert.equal((await accounts.me(token)).capMicros, 50_000_000);

  await accounts.recordUsage(member.id, 49_999_999);
  await accounts.authorizeRelay(token);
  await accounts.recordUsage(member.id, 1);
  await rejects(accounts.authorizeRelay(token), "over_cap");

  await accounts.act(member.id, "limit", { capUsd: 80 });
  await accounts.authorizeRelay(token);
  await accounts.act(member.id, "limit", { capUsd: 50 });

  clock = new Date("2026-12-31T15:00:00Z"); // midnight, 1 January in Korea
  assert.equal(monthOf(clock), "2027-01");
  assert.equal((await accounts.me(token)).monthMicros, 0);
  await accounts.authorizeRelay(token);
});

test("the operator sees every member with this month's cost and can suspend or reject", async () => {
  const accounts = setup();
  const { member } = await accounts.signup(song);
  await accounts.act(member.id, "approve");
  await accounts.recordUsage(member.id, 1_234_567);
  const [listed] = await accounts.listMembers();
  assert.equal(listed.name, "송박사");
  assert.equal(listed.monthMicros, 1_234_567);
  assert.equal(listed.passwordHash, undefined);

  const { token } = await accounts.login(song);
  await accounts.act(member.id, "suspend");
  await rejects(accounts.authorizeRelay(token), "suspended");
  await accounts.act(member.id, "reject");
  await rejects(accounts.authorizeRelay(token), "rejected");
  await rejects(accounts.act(member.id, "explode"), "bad_action");
  await rejects(accounts.act("nobody", "approve"), "no_member");
  await rejects(accounts.act(member.id, "limit", { capUsd: -1 }), "bad_cap");
});
