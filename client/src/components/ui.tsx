import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import type { User } from '../types';

export function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="logo">
      <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
        <rect width="32" height="32" rx="8" fill="var(--accent)" />
        <path d="M10 8h12v3H13.5v4H20v3h-6.5v6H10z" fill="white" />
      </svg>
      <span className="logo-word">Folio</span>
    </span>
  );
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

export function Avatar({
  user,
  size = 28,
  ring = false,
  title,
}: {
  user: Pick<User, 'name' | 'color'>;
  size?: number;
  ring?: boolean;
  title?: string;
}) {
  return (
    <span
      className={`avatar${ring ? ' avatar-ring' : ''}`}
      style={{ width: size, height: size, background: user.color, fontSize: size * 0.4 }}
      title={title ?? user.name}
      aria-label={title ?? user.name}
    >
      {initials(user.name)}
    </span>
  );
}

export function AvatarStack({ users, max = 3, size = 24 }: { users: Array<Pick<User, 'name' | 'color'>>; max?: number; size?: number }) {
  if (users.length === 0) return null;
  const shown = users.slice(0, max);
  const extra = users.length - shown.length;
  return (
    <span className="avatar-stack">
      {shown.map((u, i) => (
        <Avatar key={i} user={u} size={size} ring />
      ))}
      {extra > 0 && (
        <span className="avatar avatar-ring avatar-more" style={{ width: size, height: size, fontSize: size * 0.38 }}>
          +{extra}
        </span>
      )}
    </span>
  );
}

export function Modal({
  title,
  onClose,
  children,
  width = 520,
}: {
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
  width?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    ref.current?.querySelector<HTMLElement>('input, button, select')?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-modal="true" style={{ maxWidth: width }} ref={ref}>
        <div className="modal-header">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-label="Loading" />;
}

export function RoleBadge({ role }: { role: 'owner' | 'editor' | 'viewer' }) {
  const label = role === 'owner' ? 'Owner' : role === 'editor' ? 'Can edit' : 'Can view';
  return <span className={`badge badge-${role}`}>{label}</span>;
}
