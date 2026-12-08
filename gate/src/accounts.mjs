import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scryptAsync = promisify(scrypt);
export const DEFAULT_CAP_MICROS = 50_000_000;
const KOREA_OFFSET_MS = 9 * 60 * 60 * 1000;

/** The month a cost belongs to, by the calendar in Korea. */
export function monthOf(date) {
  return new Date(date.getTime() + KOREA_OFFSET_MS).toISOString().slice(0, 7);
}

const MESSAGES = {
  bad_email: [400, "이메일 주소를 확인해 주세요."],
  weak_password: [400, "비밀번호는 8자 이상으로 정해 주세요."],
  missing_name: [400, "이름을 적어 주세요."],
  email_taken: [409, "이미 가입된 이메일입니다. 로그인해 주세요."],
  bad_login: [401, "이메일이나 비밀번호가 맞지 않습니다."],
  unauthenticated: [401, "PreLab 계정에 다시 로그인해 주세요."],
  pending: [403, "운영자가 가입을 아직 승인하지 않았습니다. 승인되면 AI를 쓸 수 있습니다."],
  rejected: [403, "운영자가 가입을 승인하지 않았습니다. 운영자에게 문의해 주세요."],
  suspended: [403, "운영자가 계정 사용을 잠시 멈췄습니다. 운영자에게 문의해 주세요."],
  over_cap: [403, "이번 달 AI 사용 한도에 닿았습니다. 운영자에게 한도를 늘려 달라고 해 주세요."],
  request_over_cap: [403, "이 요청은 이번 달 남은 한도를 넘을 수 있어 보내지 않았습니다. 새 대화로 짧게 다시 하거나, 운영자에게 한도를 늘려 달라고 해 주세요."],
  bad_action: [400, "알 수 없는 작업입니다."],
  no_member: [404, "그런 회원이 없습니다."],
  bad_cap: [400, "한도는 0달러 이상으로 정해 주세요."],
};

export class AccountError extends Error {
  constructor(code) {
    const [status, message] = MESSAGES[code];
    super(message);
    this.code = code;
    this.status = status;
  }
}

const fail = (code) => {
  throw new AccountError(code);
};
const hashToken = (token) => createHash("sha256").update(token).digest("hex");
const normalEmail = (email) => String(email ?? "").trim().toLowerCase();

async function hashPassword(password, salt = randomBytes(16)) {
  const key = await scryptAsync(String(password), salt, 32);
  return ["scrypt", salt.toString("base64"), key.toString("base64")].join("$");
}

async function passwordMatches(password, stored) {
  const [, salt, key] = String(stored).split("$");
  if (!salt || !key) return false;
  const expected = Buffer.from(key, "base64");
  const actual = await scryptAsync(String(password), Buffer.from(salt, "base64"), expected.length);
  return timingSafeEqual(actual, expected);
}

// A fixed hash so an unknown email costs the same time as a wrong password.
const DUMMY_HASH = await hashPassword("prelab-dummy", Buffer.alloc(16));

const publicView = (member, monthMicros) => ({
  id: member.id,
  name: member.name,
  email: member.email,
  status: member.status,
  createdAt: member.createdAt,
  capMicros: member.capMicros,
  monthMicros,
});

export class Accounts {
  constructor({ store, now = () => new Date() }) {
    this.store = store;
    this.now = now;
  }

  async signup({ name, email, password } = {}) {
    const cleanName = String(name ?? "").trim();
    const cleanEmail = normalEmail(email);
    if (!cleanName) fail("missing_name");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) fail("bad_email");
    if (String(password ?? "").length < 8) fail("weak_password");
    const id = randomUUID();
    if (!(await this.store.create(`email#${cleanEmail}`, { memberId: id }))) fail("email_taken");
    const member = {
      id,
      name: cleanName.slice(0, 80),
      email: cleanEmail,
      status: "pending",
      capMicros: DEFAULT_CAP_MICROS,
      createdAt: this.now().toISOString(),
      passwordHash: await hashPassword(password),
    };
    await this.store.put(`member#${id}`, member);
    return { member: publicView(member, 0) };
  }

  async login({ email, password } = {}) {
    const link = await this.store.get(`email#${normalEmail(email)}`);
    const member = link && (await this.store.get(`member#${link.memberId}`));
    const ok = await passwordMatches(password, member?.passwordHash ?? DUMMY_HASH);
    if (!member || !ok) fail("bad_login");
    const token = `plm_${randomBytes(32).toString("base64url")}`;
    await this.store.put(`token#${hashToken(token)}`, { memberId: member.id, createdAt: this.now().toISOString() });
    return { token, member: publicView(member, await this.#monthMicros(member.id)) };
  }

  async logout(token) {
    await this.store.delete(`token#${hashToken(String(token ?? ""))}`);
  }

  async me(token) {
    const member = await this.#memberFor(token);
    return publicView(member, await this.#monthMicros(member.id));
  }

  /** The member a Claude request may be sent for; refuses with the reason otherwise. */
  /** The signed-in member if the operator has approved them; the AI cap does not matter here. */
  async approvedMember(token) {
    const member = await this.#memberFor(token);
    if (member.status !== "approved") fail(member.status);
    return publicView(member);
  }

  async authorizeRelay(token) {
    const member = await this.#memberFor(token);
    if (member.status !== "approved") fail(member.status);
    if ((await this.#monthMicros(member.id)) >= member.capMicros) fail("over_cap");
    return publicView(member);
  }

  /**
   * Holds a request's worst-case cost against this month's cap before it is
   * sent. The check and the hold are one step in the store, so requests that
   * arrive together cannot pass the cap between them. Settle with closeRequest.
   */
  async openRequest(token, estimateMicros) {
    const member = await this.#memberFor(token);
    if (member.status !== "approved") fail(member.status);
    const key = `usage#${member.id}#${monthOf(this.now())}`;
    const hold = Math.max(0, Math.ceil(estimateMicros));
    const total = await this.store.addWithin(key, "micros", hold, member.capMicros);
    if (total === undefined) {
      const used = (await this.store.get(key))?.micros ?? 0;
      fail(used >= member.capMicros ? "over_cap" : "request_over_cap");
    }
    return { member: publicView(member), hold: { key, micros: hold } };
  }

  /**
   * Settles a request once. A confirmed cost (0 for a request Anthropic
   * refused) replaces the hold; an unknown cost (undefined) leaves the whole
   * hold on the books. Later calls for the same hold change nothing.
   */
  async closeRequest(hold, actualMicros) {
    if (hold.closed) return;
    hold.closed = true;
    if (actualMicros === undefined || actualMicros === null || !Number.isFinite(actualMicros)) return;
    const difference = Math.max(0, Math.ceil(actualMicros)) - hold.micros;
    if (difference !== 0) await this.store.add(hold.key, "micros", difference);
  }

  async recordUsage(memberId, micros) {
    if (!(micros > 0)) return;
    await this.store.add(`usage#${memberId}#${monthOf(this.now())}`, "micros", Math.ceil(micros));
  }

  async listMembers() {
    const members = await this.store.list("member#");
    members.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    return Promise.all(members.map(async (member) => publicView(member, await this.#monthMicros(member.id))));
  }

  async act(memberId, action, { capUsd } = {}) {
    const statuses = { approve: "approved", reject: "rejected", suspend: "suspended" };
    if (!(action in statuses) && action !== "limit") fail("bad_action");
    const member = await this.store.get(`member#${memberId}`);
    if (!member) fail("no_member");
    if (action === "limit") {
      const cap = Number(capUsd);
      if (capUsd === undefined || capUsd === null || capUsd === "" || !Number.isFinite(cap) || cap < 0) fail("bad_cap");
      member.capMicros = Math.round(cap * 1_000_000);
    } else {
      member.status = statuses[action];
    }
    await this.store.put(`member#${memberId}`, member);
    return publicView(member, await this.#monthMicros(memberId));
  }

  async #memberFor(token) {
    const link = token && (await this.store.get(`token#${hashToken(String(token))}`));
    const member = link && (await this.store.get(`member#${link.memberId}`));
    if (!member) fail("unauthenticated");
    return member;
  }

  async #monthMicros(memberId) {
    return (await this.store.get(`usage#${memberId}#${monthOf(this.now())}`))?.micros ?? 0;
  }
}
