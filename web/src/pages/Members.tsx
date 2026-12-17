import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FormEvent, useState } from 'react';
import { Empty, ErrorNote, Loading } from '../components/Feedback';
import Modal from '../components/Modal';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  Member,
  MemberRole,
  PROVIDER_IDENTIFIER,
  PROVIDER_LABEL,
  Provider,
} from '../lib/types';

interface Draft {
  provider: Provider;
  identifier: string;
  role: MemberRole;
  displayName: string;
  note: string;
}

/** Renders ["Microsoft", "Google"] as "Microsoft and Google". */
function joinLabels(list: Provider[]): string {
  const labels = list.map((p) => PROVIDER_LABEL[p]);
  if (labels.length <= 1) return labels.join('');
  return `${labels.slice(0, -1).join(', ')} and ${labels[labels.length - 1]}`;
}

/** Microsoft and Google entries must look like an email; GitHub takes a username. */
function identifierValid(draft: Draft): boolean {
  const value = draft.identifier.trim();
  if (!value) return false;
  return PROVIDER_IDENTIFIER[draft.provider] === 'email' ? value.includes('@') : true;
}

function formatWhen(iso?: string): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function Members() {
  const queryClient = useQueryClient();
  const { me, providers } = useAuth();
  const [draft, setDraft] = useState<Draft | null>(null);

  const blankDraft = (): Draft => ({
    provider: providers[0] ?? 'aad',
    identifier: '',
    role: 'organizer',
    displayName: '',
    note: '',
  });

  const members = useQuery({ queryKey: ['members'], queryFn: api.listMembers });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['members'] });

  const add = useMutation({
    mutationFn: (value: Draft) =>
      api.addMember({
        provider: value.provider,
        identifier: value.identifier.trim(),
        role: value.role,
        displayName: value.displayName || undefined,
        note: value.note || undefined,
      }),
    onSuccess: () => {
      setDraft(null);
      invalidate();
    },
  });

  const changeRole = useMutation({
    mutationFn: ({ member, role }: { member: Member; role: MemberRole }) =>
      api.updateMember(member.id, { role }),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (member: Member) => api.removeMember(member.id),
    onSuccess: invalidate,
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (draft) add.mutate(draft);
  }

  const list = members.data?.members ?? [];
  const admins = list.filter((m) => m.role === 'admin').length;

  // Only describe the providers this deployment actually offers.
  const byIdentifier = {
    email: providers.filter((p) => PROVIDER_IDENTIFIER[p] === 'email'),
    username: providers.filter((p) => PROVIDER_IDENTIFIER[p] === 'username'),
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Access</h1>
          <p className="sub">
            Only these accounts can use the site. {list.length} invited · {admins} administrator
            {admins === 1 ? '' : 's'}.
          </p>
        </div>
        <button className="primary" onClick={() => setDraft(blankDraft())}>
          Invite someone
        </button>
      </div>

      <ErrorNote error={members.error ?? changeRole.error ?? remove.error} />

      <div className="alert info">
        Invitations are per sign-in provider:{' '}
        {byIdentifier.email.length ? (
          <>
            {joinLabels(byIdentifier.email)} accounts are identified by email address
            {byIdentifier.username.length ? ', ' : '. '}
          </>
        ) : null}
        {byIdentifier.username.length ? (
          <>{joinLabels(byIdentifier.username)} accounts by username. </>
        ) : null}
        Anyone not on this list is told to ask an organizer and never sees club data. Adding or
        removing someone takes effect immediately.
      </div>

      <div className="card">
        <div className="card-head">
          <h2>Invite list</h2>
          <span className="small muted">Organizers can edit club data; administrators also manage this list</span>
        </div>

        {members.isLoading ? (
          <Loading rows={4} />
        ) : !list.length ? (
          <Empty title="Nobody invited yet" hint="Invite the organizers who run your club days." />
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Account</th>
                  <th>Sign in with</th>
                  <th>Name</th>
                  <th>Role</th>
                  <th>Invited by</th>
                  <th>Last seen</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.map((member) => {
                  const isSelf =
                    member.identifier === me.userDetails?.toLowerCase() &&
                    (member.provider === null || member.provider === me.identityProvider);
                  return (
                    <tr key={member.id}>
                      <td>
                        <strong>{member.identifier}</strong>
                        {isSelf ? <span className="badge accent" style={{ marginLeft: '0.4rem' }}>you</span> : null}
                        {member.readOnly ? (
                          <span
                            className="badge"
                            style={{ marginLeft: '0.4rem' }}
                            title="From the ALLOWED_USERS app setting"
                          >
                            bootstrap
                          </span>
                        ) : null}
                      </td>
                      <td>
                        {member.provider ? (
                          <span className="badge">{PROVIDER_LABEL[member.provider]}</span>
                        ) : (
                          <span className="small muted" title="Matches this address on any provider">
                            any
                          </span>
                        )}
                      </td>
                      <td className="small muted">{member.displayName ?? '—'}</td>
                      <td>
                        <select
                          style={{ width: 'auto' }}
                          value={member.role}
                          disabled={member.readOnly || changeRole.isPending}
                          onChange={(event) =>
                            changeRole.mutate({ member, role: event.target.value as MemberRole })
                          }
                        >
                          <option value="organizer">Organizer</option>
                          <option value="admin">Administrator</option>
                        </select>
                      </td>
                      <td className="small muted">{member.addedBy}</td>
                      <td className="small muted">{formatWhen(member.lastSeenAt)}</td>
                      <td className="num">
                        <button
                          className="sm ghost"
                          disabled={member.readOnly || isSelf || remove.isPending}
                          title={
                            member.readOnly
                              ? 'Set in the ALLOWED_USERS app setting — remove it there'
                              : isSelf
                                ? 'You cannot remove your own access'
                                : undefined
                          }
                          onClick={() => {
                            if (window.confirm(`Remove ${member.identifier} from the invite list?`)) {
                              remove.mutate(member);
                            }
                          }}
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {draft ? (
        <Modal
          title="Invite someone"
          onClose={() => {
            setDraft(null);
            add.reset();
          }}
          footer={
            <>
              <button onClick={() => setDraft(null)}>Cancel</button>
              <button
                className="primary"
                onClick={submit}
                disabled={add.isPending || !identifierValid(draft)}
              >
                {add.isPending ? 'Inviting…' : 'Invite'}
              </button>
            </>
          }
        >
          <form onSubmit={submit} style={{ display: 'grid', gap: '0.9rem' }}>
            <ErrorNote error={add.error} />
            <label className="field">
              <span>Sign in with</span>
              <select
                value={draft.provider}
                onChange={(event) =>
                  setDraft({ ...draft, provider: event.target.value as Provider, identifier: '' })
                }
              >
                {providers.map((provider) => (
                  <option key={provider} value={provider}>
                    {PROVIDER_LABEL[provider]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>
                {PROVIDER_IDENTIFIER[draft.provider] === 'email'
                  ? 'Account email'
                  : 'GitHub username'}
              </span>
              <input
                autoFocus
                type={PROVIDER_IDENTIFIER[draft.provider] === 'email' ? 'email' : 'text'}
                placeholder={
                  PROVIDER_IDENTIFIER[draft.provider] === 'email'
                    ? 'someone@example.com'
                    : 'octocat'
                }
                value={draft.identifier}
                onChange={(event) => setDraft({ ...draft, identifier: event.target.value })}
              />
            </label>
            <label className="field">
              <span>Role</span>
              <select
                value={draft.role}
                onChange={(event) => setDraft({ ...draft, role: event.target.value as MemberRole })}
              >
                <option value="organizer">Organizer — edit players, conferences, results</option>
                <option value="admin">Administrator — also manage this invite list</option>
              </select>
            </label>
            <label className="field">
              <span>Name</span>
              <input
                value={draft.displayName}
                placeholder="Optional"
                onChange={(event) => setDraft({ ...draft, displayName: event.target.value })}
              />
            </label>
            <label className="field">
              <span>Note</span>
              <input
                value={draft.note}
                placeholder="Optional — why they have access"
                onChange={(event) => setDraft({ ...draft, note: event.target.value })}
              />
            </label>
            <p className="small muted">
              {PROVIDER_IDENTIFIER[draft.provider] === 'email'
                ? 'Must match the email on their account exactly.'
                : 'Their GitHub username, not their email address.'}{' '}
              The invitation only covers {PROVIDER_LABEL[draft.provider]} sign-in — add a separate
              entry if they use more than one. They can sign in right away.
            </p>
            <button type="submit" hidden />
          </form>
        </Modal>
      ) : null}
    </>
  );
}
