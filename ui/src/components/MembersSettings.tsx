// Settings → PreLab 계정 (sign up, sign in, approval status) and, on the
// operator's computer only, 운영자 (approve members and set monthly limits)
// and 공유받은 연구 (studies members shared).
import { useQuery } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import {
  memberLogin,
  memberLogout,
  memberSignup,
  operatorAct,
  type GateMember,
  type MemberStatus,
} from "../api";
import { setScopedQueryData } from "../queries/client";
import { getMemberStatusQuery, getOperatorMembersQuery } from "../queries/settings";
import { m } from "../paraglide/messages.js";
import { SharedStudies } from "./SharedStudies";
import { Badge, Button, Input, LoadingRow, Spinner } from "./ui";
import { capFromInput, formatUsd, signupProblem, statusTone } from "./memberView";

const CARD = "bg-background border border-border rounded-lg py-4 px-4 mb-4";
const FIELD = "flex flex-col gap-1 text-sm text-subtext";
const ERROR = "text-accent-red text-sm whitespace-pre-wrap mt-2";

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

function statusLabel(status: GateMember["status"]) {
  switch (status) {
    case "approved":
      return m.member_status_approved();
    case "rejected":
      return m.member_status_rejected();
    case "suspended":
      return m.member_status_suspended();
    default:
      return m.member_status_pending();
  }
}

function statusHint(status: GateMember["status"]) {
  if (status === "approved") return m.member_hint_approved();
  if (status === "pending" || status === undefined) return m.member_hint_pending();
  return m.member_hint_blocked();
}

const PROBLEM_TEXT = {
  name: () => m.member_problem_name(),
  email: () => m.member_problem_email(),
  password: () => m.member_problem_password(),
  confirm: () => m.member_problem_confirm(),
};

export function MembersSettings() {
  const options = getMemberStatusQuery();
  const query = useQuery(options);
  const status = query.data;
  const setStatus = (next: MemberStatus) => setScopedQueryData(options.queryKey, () => next);

  return (
    <>
      <h2>{m.member_account_title()}</h2>
      <p className="text-sm text-subtext mt-0 mb-3 leading-relaxed">{m.member_account_intro()}</p>
      {!status ? (
        query.error ? (
          <div className={ERROR}>{errorText(query.error)}</div>
        ) : (
          <LoadingRow>
            <Spinner />
          </LoadingRow>
        )
      ) : status.signedIn ? (
        <SignedIn status={status} onChange={setStatus} onRefresh={() => void query.refetch()} refreshing={query.isFetching} />
      ) : status.operator ? (
        <div className={CARD}>
          <p className="m-0 text-sm">{m.operator_uses_own_login()}</p>
        </div>
      ) : status.gateConfigured ? (
        <SignInForm notice={status.notice} onSignedIn={setStatus} />
      ) : (
        <div className={CARD}>
          <p className="m-0 text-sm">{m.member_no_gate()}</p>
        </div>
      )}
      {status?.operator && <OperatorPanel />}
      {status?.operator && <SharedStudies />}
    </>
  );
}

function SignedIn({
  status,
  onChange,
  onRefresh,
  refreshing,
}: {
  status: MemberStatus;
  onChange: (next: MemberStatus) => void;
  onRefresh: () => void;
  refreshing: boolean;
}) {
  const member = status.member;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const signOut = () => {
    setBusy(true);
    setError(null);
    memberLogout()
      .then(onChange)
      .catch((err) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };
  return (
    <div className={CARD}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-base font-medium">{member?.name}</div>
          <div className="text-sm text-subtext break-all">{member?.email}</div>
        </div>
        {member?.status && <Badge variant={statusTone(member.status)}>{statusLabel(member.status)}</Badge>}
      </div>
      <p className="text-sm mt-3 mb-0 leading-relaxed">{statusHint(member?.status)}</p>
      {member?.capMicros !== undefined && (
        <p className="text-sm text-subtext mt-1 mb-0">
          {m.member_month_use({ used: formatUsd(member.monthMicros), cap: formatUsd(member.capMicros) })}
        </p>
      )}
      {status.notice && <div className={ERROR}>{status.notice}</div>}
      {error && <div className={ERROR}>{error}</div>}
      <div className="flex flex-wrap gap-2 mt-3">
        <Button type="button" onClick={onRefresh} disabled={refreshing}>
          {m.member_check_again()}
        </Button>
        <Button type="button" variant="ghost" onClick={signOut} disabled={busy}>
          {m.member_sign_out()}
        </Button>
      </div>
    </div>
  );
}

function SignInForm({ notice, onSignedIn }: { notice?: string; onSignedIn: (next: MemberStatus) => void }) {
  const [mode, setMode] = useState<"signIn" | "signUp">("signIn");
  const [fields, setFields] = useState({ name: "", email: "", password: "", confirm: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof typeof fields) => (event: { target: { value: string } }) =>
    setFields((current) => ({ ...current, [key]: event.target.value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (mode === "signUp") {
      const problem = signupProblem(fields);
      if (problem) {
        setError(PROBLEM_TEXT[problem]());
        return;
      }
    }
    setBusy(true);
    setError(null);
    const credentials = { email: fields.email.trim(), password: fields.password };
    const done =
      mode === "signUp"
        ? memberSignup({ name: fields.name.trim(), ...credentials }).then(() => memberLogin(credentials))
        : memberLogin(credentials);
    done
      .then(onSignedIn)
      .catch((err) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };

  return (
    <form className={CARD} onSubmit={submit}>
      <div className="flex gap-1 mb-3" role="tablist">
        <Button type="button" size="small" variant="ghost" active={mode === "signIn"} role="tab" aria-selected={mode === "signIn"} onClick={() => setMode("signIn")}>
          {m.member_tab_sign_in()}
        </Button>
        <Button type="button" size="small" variant="ghost" active={mode === "signUp"} role="tab" aria-selected={mode === "signUp"} onClick={() => setMode("signUp")}>
          {m.member_tab_sign_up()}
        </Button>
      </div>
      <div className="flex flex-col gap-3 max-w-sm">
        {mode === "signUp" && (
          <label className={FIELD}>
            {m.member_name()}
            <Input value={fields.name} onChange={set("name")} autoComplete="name" />
          </label>
        )}
        <label className={FIELD}>
          {m.member_email()}
          <Input type="email" value={fields.email} onChange={set("email")} autoComplete="email" />
        </label>
        <label className={FIELD}>
          {mode === "signUp" ? `${m.member_password()} (${m.member_password_hint()})` : m.member_password()}
          <Input
            type="password"
            value={fields.password}
            onChange={set("password")}
            autoComplete={mode === "signUp" ? "new-password" : "current-password"}
          />
        </label>
        {mode === "signUp" && (
          <label className={FIELD}>
            {m.member_password_confirm()}
            <Input type="password" value={fields.confirm} onChange={set("confirm")} autoComplete="new-password" />
          </label>
        )}
      </div>
      {(error ?? notice) && <div className={ERROR}>{error ?? notice}</div>}
      <div className="mt-3">
        <Button type="submit" variant="primary" disabled={busy}>
          {mode === "signUp" ? m.member_sign_up() : m.member_sign_in()}
        </Button>
      </div>
    </form>
  );
}

function OperatorPanel() {
  const query = useQuery(getOperatorMembersQuery());
  const members = query.data?.members;
  return (
    <>
      <h2 className="mt-6">{m.operator_title()}</h2>
      <p className="text-sm text-subtext mt-0 mb-3 leading-relaxed">{m.operator_intro()}</p>
      <div className={CARD}>
        {!members ? (
          query.error ? (
            <div className={ERROR}>{errorText(query.error)}</div>
          ) : (
            <LoadingRow>
              <Spinner />
            </LoadingRow>
          )
        ) : members.length === 0 ? (
          <p className="m-0 text-sm">{m.operator_empty()}</p>
        ) : (
          <ul className="list-none m-0 p-0 flex flex-col">
            {members.map((member) => (
              <OperatorRow key={member.id} member={member} onChanged={() => void query.refetch()} />
            ))}
          </ul>
        )}
        <div className="mt-3">
          <Button type="button" size="small" onClick={() => void query.refetch()} disabled={query.isFetching}>
            {m.operator_refresh()}
          </Button>
        </div>
      </div>
    </>
  );
}

function OperatorRow({ member, onChanged }: { member: GateMember; onChanged: () => void }) {
  const [cap, setCap] = useState(String((member.capMicros ?? 0) / 1_000_000));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const act = (action: "approve" | "reject" | "suspend" | "limit", capUsd?: number) => {
    if (!member.id) return;
    setBusy(true);
    setError(null);
    operatorAct(member.id, action, capUsd)
      .then(onChanged)
      .catch((err) => setError(errorText(err)))
      .finally(() => setBusy(false));
  };
  const saveCap = () => {
    const value = capFromInput(cap);
    if (value === null) {
      setError(m.operator_cap_invalid());
      return;
    }
    act("limit", value);
  };
  const joined = member.createdAt ? new Date(member.createdAt).toLocaleDateString() : "";

  return (
    <li className="py-3 border-t border-border first:border-t-0 first:pt-0">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="text-base font-medium">{member.name}</div>
          <div className="text-sm text-subtext break-all">
            {member.email}
            {joined && ` · ${m.operator_joined({ date: joined })}`}
          </div>
        </div>
        <Badge variant={statusTone(member.status ?? "")}>{statusLabel(member.status)}</Badge>
      </div>
      <p className="text-sm text-subtext mt-1 mb-0">
        {m.member_month_use({ used: formatUsd(member.monthMicros), cap: formatUsd(member.capMicros) })}
      </p>
      <div className="flex flex-wrap items-end gap-2 mt-2">
        {member.status !== "approved" && (
          <Button type="button" size="small" variant="primary" disabled={busy} onClick={() => act("approve")}>
            {m.operator_approve()}
          </Button>
        )}
        {member.status === "approved" && (
          <Button type="button" size="small" disabled={busy} onClick={() => act("suspend")}>
            {m.operator_suspend()}
          </Button>
        )}
        {member.status === "pending" && (
          <Button type="button" size="small" variant="danger" disabled={busy} onClick={() => act("reject")}>
            {m.operator_reject()}
          </Button>
        )}
        <label className={`${FIELD} ml-auto`}>
          {m.operator_cap_label()}
          <Input className="w-24" inputMode="decimal" value={cap} onChange={(event) => setCap(event.target.value)} />
        </label>
        <Button type="button" size="small" disabled={busy} onClick={saveCap}>
          {m.operator_cap_save()}
        </Button>
      </div>
      {error && <div className={ERROR}>{error}</div>}
    </li>
  );
}
