import { FilePlus2, FileText, FileUp, LogOut, MoreHorizontal, Pencil, Search, Trash2, UploadCloud, Users } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, SUPPORTED_UPLOADS, SUPPORTED_UPLOADS_LABEL } from '../api';
import { useAuth } from '../auth';
import { Avatar, AvatarStack, Logo, RoleBadge, Spinner } from '../components/ui';
import { firstName, timeAgo } from '../lib/format';
import { useToast } from '../toast';
import type { DocSummary } from '../types';

type Tab = 'all' | 'owned' | 'shared';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function HomePage() {
  const { user, logout } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const [docs, setDocs] = useState<{ owned: DocSummary[]; shared: DocSummary[] } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('all');
  const [query, setQuery] = useState('');
  const [creating, setCreating] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [userMenu, setUserMenu] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  const load = useCallback(() => {
    setLoadError(null);
    api
      .listDocuments()
      .then(setDocs)
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : 'Could not load documents.'));
  }, []);

  useEffect(load, [load]);

  const visible = useMemo(() => {
    if (!docs) return [];
    const list =
      tab === 'owned'
        ? docs.owned
        : tab === 'shared'
          ? docs.shared
          : [...docs.owned, ...docs.shared].sort((a, b) => +new Date(b.updatedAt) - +new Date(a.updatedAt));
    const q = query.trim().toLowerCase();
    return q ? list.filter((d) => d.title.toLowerCase().includes(q) || d.snippet.toLowerCase().includes(q)) : list;
  }, [docs, tab, query]);

  const createDoc = async () => {
    setCreating(true);
    try {
      const { document } = await api.createDocument();
      navigate(`/d/${document.id}`);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not create a document.', 'error');
      setCreating(false);
    }
  };

  const importFile = async (file: File) => {
    setUploading(true);
    try {
      const { document } = await api.importAsDocument(file);
      toast(`Imported “${file.name}”`, 'success');
      navigate(`/d/${document.id}`);
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Upload failed.', 'error');
      setUploading(false);
    }
  };

  const onPick = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void importFile(file);
  };

  // Whole-page drag & drop target for imports.
  const onDragEnter = (e: DragEvent) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    dragDepth.current += 1;
    setDragging(true);
  };
  const onDragLeave = () => {
    dragDepth.current = Math.max(0, dragDepth.current - 1);
    if (dragDepth.current === 0) setDragging(false);
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    dragDepth.current = 0;
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void importFile(file);
  };

  const rename = async (d: DocSummary) => {
    const next = window.prompt('Rename document', d.title)?.trim();
    if (!next || next === d.title) return;
    try {
      await api.renameDocument(d.id, next);
      load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Rename failed.', 'error');
    }
  };

  const remove = async (d: DocSummary) => {
    if (!window.confirm(`Delete “${d.title}” for everyone? This can’t be undone.`)) return;
    try {
      await api.deleteDocument(d.id);
      toast('Document deleted', 'success');
      load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Delete failed.', 'error');
    }
  };

  const leave = async (d: DocSummary) => {
    if (!user || !window.confirm(`Remove “${d.title}” from your documents?`)) return;
    try {
      await api.removeShare(d.id, user.id);
      toast('Removed from your documents', 'success');
      load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not leave.', 'error');
    }
  };

  const counts = {
    all: (docs?.owned.length ?? 0) + (docs?.shared.length ?? 0),
    owned: docs?.owned.length ?? 0,
    shared: docs?.shared.length ?? 0,
  };

  return (
    <div className="home" onDragEnter={onDragEnter} onDragLeave={onDragLeave} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <header className="topbar">
        <Logo />
        <label className="search">
          <Search size={16} />
          <input placeholder="Search documents" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search documents" />
        </label>
        <div className="menu-wrap">
          <button className="user-btn" onClick={() => setUserMenu((o) => !o)} aria-expanded={userMenu}>
            {user && <Avatar user={user} size={32} />}
            <span className="user-name">{user?.name}</span>
          </button>
          {userMenu && (
            <>
              <div className="menu-scrim" onClick={() => setUserMenu(false)} />
              <div className="menu menu-right" role="menu">
                <div className="menu-head">
                  <strong>{user?.name}</strong>
                  <span className="muted small">{user?.email}</span>
                </div>
                <button role="menuitem" onClick={() => void logout()}>
                  <LogOut size={16} /> Sign out / switch user
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      <main className="home-main">
        <section className="hero">
          <h1>
            {greeting()}, {user ? firstName(user.name) : ''}
          </h1>
          <p className="muted">Write, import and share documents with your team.</p>
        </section>

        <section className="start-row">
          <button className="start-card start-new" onClick={createDoc} disabled={creating}>
            <span className="start-icon">{creating ? <Spinner /> : <FilePlus2 size={22} />}</span>
            <span className="start-text">
              <strong>Blank document</strong>
              <span className="muted small">Start from scratch</span>
            </span>
          </button>
          <button className="start-card start-import" onClick={() => fileInput.current?.click()} disabled={uploading}>
            <span className="start-icon">{uploading ? <Spinner /> : <FileUp size={22} />}</span>
            <span className="start-text">
              <strong>Import a file</strong>
              <span className="muted small">Drop or choose {SUPPORTED_UPLOADS_LABEL}</span>
            </span>
          </button>
          <input ref={fileInput} type="file" accept={SUPPORTED_UPLOADS} hidden onChange={onPick} />
        </section>

        <div className="tabs" role="tablist">
          {(
            [
              ['all', 'All documents'],
              ['owned', 'Owned by me'],
              ['shared', 'Shared with me'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              role="tab"
              aria-selected={tab === key}
              className={`tab${tab === key ? ' is-active' : ''}`}
              onClick={() => setTab(key)}
            >
              {label} <span className="tab-count">{counts[key]}</span>
            </button>
          ))}
        </div>

        {loadError ? (
          <div className="empty-card">
            <p>{loadError}</p>
            <button className="btn" onClick={load}>
              Try again
            </button>
          </div>
        ) : !docs ? (
          <div className="doc-grid">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="doc-card skeleton" />
            ))}
          </div>
        ) : visible.length === 0 ? (
          <EmptyState tab={tab} query={query} onCreate={createDoc} />
        ) : (
          <div className="doc-grid">
            {visible.map((d) => (
              <DocCard key={d.id} doc={d} meId={user?.id} onRename={rename} onDelete={remove} onLeave={leave} />
            ))}
          </div>
        )}
      </main>

      {dragging && (
        <div className="drop-overlay">
          <div>
            <UploadCloud size={48} strokeWidth={1.5} />
            <h2>Drop to import as a new document</h2>
            <p>{SUPPORTED_UPLOADS_LABEL}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function DocCard({
  doc,
  meId,
  onRename,
  onDelete,
  onLeave,
}: {
  doc: DocSummary;
  meId?: string;
  onRename: (d: DocSummary) => void;
  onDelete: (d: DocSummary) => void;
  onLeave: (d: DocSummary) => void;
}) {
  const [menu, setMenu] = useState(false);
  const owned = doc.role === 'owner';
  return (
    <div className="doc-card">
      <Link to={`/d/${doc.id}`} className="doc-card-link" aria-label={`Open ${doc.title}`}>
        <div className="doc-thumb">
          <div className="doc-thumb-page">
            <span className="thumb-title">{doc.title}</span>
            <span className="thumb-text">{doc.snippet || 'Empty document'}</span>
          </div>
          {!owned && (
            <span className="shared-ribbon">
              <Users size={12} /> Shared with you
            </span>
          )}
        </div>
        <div className="doc-card-body">
          <h3 title={doc.title}>
            <FileText size={16} className="doc-icon" />
            <span>{doc.title}</span>
          </h3>
          <div className="doc-meta">
            {owned ? (
              doc.collaborators.length > 0 ? (
                <span className="meta-shared" title={doc.collaborators.map((c) => `${c.name} (${c.role})`).join(', ')}>
                  <AvatarStack users={doc.collaborators} size={20} /> Shared with {doc.collaborators.length}
                </span>
              ) : (
                <span className="muted">Only you</span>
              )
            ) : (
              <span className="meta-shared">
                <Avatar user={doc.owner} size={20} /> {doc.owner.id === meId ? 'You' : firstName(doc.owner.name)}
                <RoleBadge role={doc.role} />
              </span>
            )}
          </div>
          <div className="doc-time muted small">
            Edited {timeAgo(doc.updatedAt)}
            {doc.updatedBy ? ` by ${firstName(doc.updatedBy)}` : ''}
          </div>
        </div>
      </Link>
      <div className="menu-wrap doc-card-menu">
        <button className="icon-btn" aria-label={`Actions for ${doc.title}`} onClick={() => setMenu((m) => !m)}>
          <MoreHorizontal size={18} />
        </button>
        {menu && (
          <>
            <div className="menu-scrim" onClick={() => setMenu(false)} />
            <div className="menu menu-right" role="menu" onClick={() => setMenu(false)}>
              {doc.role !== 'viewer' && (
                <button role="menuitem" onClick={() => onRename(doc)}>
                  <Pencil size={16} /> Rename
                </button>
              )}
              {owned ? (
                <button role="menuitem" className="danger" onClick={() => onDelete(doc)}>
                  <Trash2 size={16} /> Delete
                </button>
              ) : (
                <button role="menuitem" className="danger" onClick={() => onLeave(doc)}>
                  <LogOut size={16} /> Remove from my documents
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function EmptyState({ tab, query, onCreate }: { tab: Tab; query: string; onCreate: () => void }) {
  if (query) {
    return (
      <div className="empty-card">
        <Search size={36} strokeWidth={1.4} />
        <h2>No documents match “{query}”</h2>
      </div>
    );
  }
  if (tab === 'shared') {
    return (
      <div className="empty-card">
        <Users size={36} strokeWidth={1.4} />
        <h2>Nothing shared with you yet</h2>
        <p className="muted">When a teammate shares a document with you, it shows up here.</p>
      </div>
    );
  }
  return (
    <div className="empty-card">
      <FileText size={36} strokeWidth={1.4} />
      <h2>No documents yet</h2>
      <p className="muted">Create your first document or import a file to get started.</p>
      <button className="btn btn-primary" onClick={onCreate}>
        <FilePlus2 size={16} /> New document
      </button>
    </div>
  );
}
