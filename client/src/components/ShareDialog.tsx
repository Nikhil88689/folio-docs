import { Check, Link2, Lock, Trash2, UserPlus } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { useToast } from '../toast';
import type { DocDetail, User } from '../types';
import { Avatar, Modal, RoleBadge, Spinner } from './ui';

export function ShareDialog({
  doc,
  onClose,
  onChange,
}: {
  doc: DocDetail;
  onClose: () => void;
  onChange: (doc: DocDetail) => void;
}) {
  const { user } = useAuth();
  const toast = useToast();
  const isOwner = doc.role === 'owner';
  const [directory, setDirectory] = useState<User[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'viewer' | 'editor'>('editor');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (isOwner) api.users().then(({ users }) => setDirectory(users)).catch(() => {});
  }, [isOwner]);

  // Suggest teammates who don't already have access.
  const suggestions = useMemo(() => {
    const taken = new Set(doc.collaborators.map((c) => c.id));
    return directory.filter((u) => !taken.has(u.id));
  }, [directory, doc.collaborators]);

  const invite = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const target = email.trim().toLowerCase();
    if (!target) return setError('Enter a teammate’s email.');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(target)) return setError('That doesn’t look like an email address.');
    setBusy(true);
    try {
      const { document } = await api.share(doc.id, target, role);
      onChange(document);
      const added = document.collaborators.find((c) => c.email === target);
      toast(`Shared with ${added?.name ?? target} (${role === 'editor' ? 'can edit' : 'can view'})`, 'success');
      setEmail('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not share the document.');
    } finally {
      setBusy(false);
    }
  };

  const changeRole = async (userId: string, next: 'viewer' | 'editor') => {
    try {
      const { document } = await api.updateShare(doc.id, userId, next);
      onChange(document);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not update access.', 'error');
    }
  };

  const remove = async (userId: string, name: string) => {
    try {
      await api.removeShare(doc.id, userId);
      onChange({ ...doc, collaborators: doc.collaborators.filter((c) => c.id !== userId) });
      toast(`Removed ${name}’s access`, 'success');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not remove access.', 'error');
    }
  };

  const copyLink = async () => {
    await navigator.clipboard?.writeText(window.location.href).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <Modal title={<>Share “{doc.title}”</>} onClose={onClose}>
      {isOwner ? (
        <form className="share-form" onSubmit={invite}>
          <div className="share-input-row">
            <input
              className="input"
              type="email"
              list="teammates"
              placeholder="Add a teammate by email"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                setError(null);
              }}
              aria-label="Teammate email"
              aria-invalid={!!error}
            />
            <datalist id="teammates">
              {suggestions.map((u) => (
                <option key={u.id} value={u.email}>
                  {u.name}
                </option>
              ))}
            </datalist>
            <select className="select" value={role} onChange={(e) => setRole(e.target.value as 'viewer' | 'editor')} aria-label="Role">
              <option value="editor">Can edit</option>
              <option value="viewer">Can view</option>
            </select>
            <button className="btn btn-primary" disabled={busy}>
              {busy ? <Spinner size={14} /> : <UserPlus size={16} />} Invite
            </button>
          </div>
          {error && <p className="field-error">{error}</p>}
          {suggestions.length > 0 && (
            <div className="suggestions">
              {suggestions.map((u) => (
                <button type="button" key={u.id} className="chip" onClick={() => setEmail(u.email)}>
                  <Avatar user={u} size={18} /> {u.name}
                </button>
              ))}
            </div>
          )}
        </form>
      ) : (
        <p className="muted share-note">
          <Lock size={14} /> Only the owner, {doc.owner.name}, can change who has access.
        </p>
      )}

      <h3 className="section-label">People with access</h3>
      <ul className="people">
        <li>
          <Avatar user={doc.owner} size={34} />
          <div className="people-main">
            <strong>
              {doc.owner.name}
              {doc.owner.id === user?.id && ' (you)'}
            </strong>
            <span className="muted">{doc.owner.email}</span>
          </div>
          <RoleBadge role="owner" />
        </li>
        {doc.collaborators.map((c) => (
          <li key={c.id}>
            <Avatar user={c} size={34} />
            <div className="people-main">
              <strong>
                {c.name}
                {c.id === user?.id && ' (you)'}
              </strong>
              <span className="muted">{c.email}</span>
            </div>
            {isOwner ? (
              <>
                <select
                  className="select select-sm"
                  value={c.role}
                  onChange={(e) => changeRole(c.id, e.target.value as 'viewer' | 'editor')}
                  aria-label={`Access for ${c.name}`}
                >
                  <option value="editor">Can edit</option>
                  <option value="viewer">Can view</option>
                </select>
                <button className="icon-btn danger" onClick={() => remove(c.id, c.name)} aria-label={`Remove ${c.name}`} data-tip="Remove access">
                  <Trash2 size={16} />
                </button>
              </>
            ) : (
              <RoleBadge role={c.role} />
            )}
          </li>
        ))}
        {doc.collaborators.length === 0 && <li className="people-empty muted">Not shared with anyone yet.</li>}
      </ul>

      <div className="modal-footer">
        <span className="muted small">
          <Lock size={13} /> Only people listed above can open this link.
        </span>
        <button className="btn btn-ghost" onClick={copyLink}>
          {copied ? <Check size={16} /> : <Link2 size={16} />} {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
    </Modal>
  );
}
