import TextAlign from '@tiptap/extension-text-align';
import { Placeholder } from '@tiptap/extensions';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CloudOff,
  Download,
  Eye,
  FileText,
  FileUp,
  LogOut,
  MoreVertical,
  Printer,
  Share2,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, ApiError, SUPPORTED_UPLOADS, SUPPORTED_UPLOADS_LABEL } from '../api';
import { useAuth } from '../auth';
import { ShareDialog } from '../components/ShareDialog';
import { Toolbar } from '../components/Toolbar';
import { Avatar, Logo, RoleBadge, Spinner } from '../components/ui';
import { exportHtml, exportMarkdown } from '../lib/export';
import { firstName, timeAgo } from '../lib/format';
import { useToast } from '../toast';
import type { DocDetail, PresenceInfo, Role } from '../types';

type SaveStatus = 'saved' | 'dirty' | 'saving' | 'error' | 'conflict';

const AUTOSAVE_DELAY_MS = 900;
const PRESENCE_INTERVAL_MS = 4000;

export default function DocumentPage() {
  const { id = '' } = useParams();
  const [doc, setDoc] = useState<DocDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDoc(null);
    setError(null);
    api
      .getDocument(id)
      .then(({ document }) => setDoc(document))
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Could not open this document.'));
  }, [id]);

  if (error) {
    return (
      <div className="center-screen">
        <div className="empty-card">
          <FileText size={40} strokeWidth={1.4} />
          <h2>Can’t open this document</h2>
          <p className="muted">{error}</p>
          <Link to="/" className="btn btn-primary">
            Back to documents
          </Link>
        </div>
      </div>
    );
  }
  if (!doc) {
    return (
      <div className="center-screen">
        <Spinner size={28} />
      </div>
    );
  }
  return <DocumentEditor key={doc.id} initial={doc} />;
}

function DocumentEditor({ initial }: { initial: DocDetail }) {
  const { user } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const id = initial.id;

  const [doc, setDoc] = useState(initial);
  const [status, setStatus] = useState<SaveStatus>('saved');
  const [conflictBy, setConflictBy] = useState<string | null>(null);
  const [viewers, setViewers] = useState<PresenceInfo['viewers']>([]);
  const [shareOpen, setShareOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [importing, setImporting] = useState(false);
  const canEdit = doc.role !== 'viewer';

  // Refs hold the save machinery's state so callbacks registered once (editor events,
  // intervals) always see current values.
  const editorRef = useRef<Editor | null>(null);
  const versionRef = useRef(initial.version);
  const savedHtmlRef = useRef(initial.content);
  const timerRef = useRef<number | undefined>(undefined);
  const savingRef = useRef(false);
  const pendingRef = useRef(false);
  const conflictRef = useRef(false);
  const roleRef = useRef<Role>(initial.role);
  const fileInput = useRef<HTMLInputElement>(null);

  const isDirty = () => {
    const ed = editorRef.current;
    return !!ed && ed.getHTML() !== savedHtmlRef.current;
  };

  const save = useCallback(async (): Promise<void> => {
    window.clearTimeout(timerRef.current);
    const ed = editorRef.current;
    if (!ed || conflictRef.current || roleRef.current === 'viewer') return;
    if (savingRef.current) {
      pendingRef.current = true; // another save is in flight; run again when it finishes
      return;
    }
    const html = ed.getHTML();
    if (html === savedHtmlRef.current) {
      setStatus('saved');
      return;
    }

    savingRef.current = true;
    setStatus('saving');
    try {
      const { document } = await api.saveContent(id, html, versionRef.current);
      versionRef.current = document.version;
      savedHtmlRef.current = html;
      setDoc((d) => ({ ...d, version: document.version, updatedAt: document.updatedAt, updatedBy: document.updatedBy }));
      setStatus(ed.getHTML() === html ? 'saved' : 'dirty');
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        conflictRef.current = true;
        setConflictBy(err.details?.updatedBy ?? 'Someone');
        setStatus('conflict');
      } else if (err instanceof ApiError && err.status === 403) {
        roleRef.current = 'viewer';
        setDoc((d) => ({ ...d, role: 'viewer' }));
        setStatus('error');
        toast('Your access changed to view-only. Your latest edits were not saved.', 'error');
      } else if (err instanceof ApiError && err.status === 404) {
        toast('You no longer have access to this document.', 'error');
        navigate('/');
      } else {
        setStatus('error');
        // Network hiccup: keep the edits locally and retry.
        timerRef.current = window.setTimeout(() => void save(), 5000);
      }
    } finally {
      savingRef.current = false;
      if (pendingRef.current) {
        pendingRef.current = false;
        void save();
      } else if (isDirty() && !conflictRef.current && roleRef.current !== 'viewer') {
        timerRef.current = window.setTimeout(() => void save(), AUTOSAVE_DELAY_MS);
      }
    }
  }, [id, navigate, toast]);

  const scheduleSave = useCallback(() => {
    if (conflictRef.current) return;
    setStatus((s) => (s === 'saving' ? s : 'dirty'));
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => void save(), AUTOSAVE_DELAY_MS);
  }, [save]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
        link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' } },
      }),
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Placeholder.configure({ placeholder: 'Start writing, or type “#” + space for a heading…' }),
    ],
    content: initial.content,
    editable: initial.role !== 'viewer',
    editorProps: { attributes: { class: 'prose', spellcheck: 'true', 'aria-label': 'Document body' } },
    onCreate: ({ editor: ed }) => {
      editorRef.current = ed;
      // TipTap normalizes HTML on load; treat the normalized form as the saved baseline.
      savedHtmlRef.current = ed.getHTML();
    },
    onUpdate: () => scheduleSave(),
  });

  const words = useEditorState({
    editor,
    selector: ({ editor: e }) => (e ? e.getText().trim().split(/\s+/).filter(Boolean).length : 0),
  });

  useEffect(() => {
    roleRef.current = doc.role;
    // emitUpdate=false: toggling editability is not a content change and must not trigger autosave.
    editor?.setEditable(doc.role !== 'viewer', false);
  }, [doc.role, editor]);

  useEffect(() => {
    document.title = `${doc.title} · Folio`;
    return () => {
      document.title = 'Folio';
    };
  }, [doc.title]);

  // Ctrl/Cmd+S saves immediately; warn before closing the tab with unsaved edits.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void save();
      }
    };
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isDirty() || savingRef.current) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, [save]);

  // Flush on unmount (in-app navigation) so nothing typed is lost.
  useEffect(() => () => void save(), [save]);

  const applyRemote = useCallback((latest: DocDetail) => {
    const ed = editorRef.current;
    if (!ed) return;
    const { from, to } = ed.state.selection;
    ed.commands.setContent(latest.content, { emitUpdate: false });
    const max = ed.state.doc.content.size;
    ed.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) });
    versionRef.current = latest.version;
    savedHtmlRef.current = ed.getHTML();
    setDoc(latest);
  }, []);

  // Presence heartbeat doubles as lightweight change polling (no websocket needed at this scale).
  useEffect(() => {
    let stopped = false;
    const tick = async () => {
      try {
        const info = await api.presence(id, roleRef.current === 'viewer' ? 'viewing' : 'editing');
        if (stopped) return;
        setViewers(info.viewers);
        if (info.role !== roleRef.current) {
          const wasViewer = roleRef.current === 'viewer';
          roleRef.current = info.role;
          setDoc((d) => ({ ...d, role: info.role }));
          toast(wasViewer ? 'You can now edit this document.' : 'Your access changed to view-only.', 'info');
        }
        setDoc((d) => (d.title !== info.title && document.activeElement?.id !== 'doc-title' ? { ...d, title: info.title } : d));
        if (info.version > versionRef.current && !savingRef.current && !conflictRef.current && !isDirty()) {
          const { document: latest } = await api.getDocument(id);
          if (stopped || isDirty()) return;
          applyRemote(latest);
          if (latest.updatedBy && latest.updatedBy !== user?.name) toast(`Updated with ${firstName(latest.updatedBy)}’s latest changes`, 'info');
        }
      } catch (err) {
        if (err instanceof ApiError && err.status === 404 && !stopped) {
          toast('You no longer have access to this document.', 'error');
          navigate('/');
        }
      }
    };
    void tick();
    const handle = window.setInterval(tick, PRESENCE_INTERVAL_MS);
    return () => {
      stopped = true;
      window.clearInterval(handle);
      api.leave(id);
    };
  }, [id, applyRemote, navigate, toast, user?.name]);

  const resolveConflict = async (keep: 'theirs' | 'mine') => {
    try {
      const { document: latest } = await api.getDocument(id);
      if (keep === 'theirs') {
        applyRemote(latest);
        setStatus('saved');
      } else {
        versionRef.current = latest.version; // rebase my content onto their version and overwrite
      }
      conflictRef.current = false;
      setConflictBy(null);
      if (keep === 'mine') await save();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not load the latest version.', 'error');
    }
  };

  const goBack = async () => {
    await save();
    navigate('/');
  };

  const onImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !editor) return;
    setImporting(true);
    try {
      const { html } = await api.convertFile(file);
      editor.chain().focus().insertContent(html).run();
      toast(`Imported “${file.name}” at the cursor`, 'success');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Import failed.', 'error');
    } finally {
      setImporting(false);
    }
  };

  const onDelete = async () => {
    setMenuOpen(false);
    if (!window.confirm(`Delete “${doc.title}” for everyone? This can’t be undone.`)) return;
    try {
      conflictRef.current = true; // stop autosave
      await api.deleteDocument(id);
      toast('Document deleted', 'success');
      navigate('/');
    } catch (err) {
      conflictRef.current = false;
      toast(err instanceof ApiError ? err.message : 'Could not delete.', 'error');
    }
  };

  const onLeave = async () => {
    setMenuOpen(false);
    if (!user || !window.confirm(`Remove yourself from “${doc.title}”? You’ll need ${doc.owner.name} to share it again.`)) return;
    try {
      await save();
      await api.removeShare(id, user.id);
      toast('You left the document', 'success');
      navigate('/');
    } catch (err) {
      toast(err instanceof ApiError ? err.message : 'Could not leave.', 'error');
    }
  };

  const html = () => editor?.getHTML() ?? doc.content;

  return (
    <div className="doc-shell">
      <header className="doc-header">
        <div className="doc-header-left">
          <button className="icon-btn" onClick={goBack} aria-label="Back to documents" data-tip="All documents">
            <ArrowLeft size={20} />
          </button>
          <Link to="/" className="doc-logo" aria-label="Folio home">
            <Logo size={26} />
          </Link>
          <div className="doc-title-wrap">
            <TitleInput doc={doc} canEdit={canEdit} onRenamed={(d) => setDoc((cur) => ({ ...cur, title: d.title }))} />
            <div className="doc-subtitle">
              <SaveIndicator status={status} canEdit={canEdit} onRetry={() => void save()} />
              <span className="dot" />
              {doc.role === 'owner' ? (
                <span>Owned by you</span>
              ) : (
                <span>
                  Shared by {doc.owner.name} · <RoleBadge role={doc.role} />
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="doc-header-right">
          {viewers.length > 0 && (
            <div className="presence" aria-label="Also here">
              {viewers.map((v) => (
                <Avatar key={v.id} user={v} size={30} ring title={`${v.name} is ${v.mode} now`} />
              ))}
              <span className="presence-label">{viewers.length === 1 ? `${firstName(viewers[0].name)} is here` : `${viewers.length} others here`}</span>
            </div>
          )}
          <button className="btn btn-primary" onClick={() => setShareOpen(true)}>
            <Share2 size={16} /> <span className="hide-sm">{doc.role === 'owner' ? 'Share' : 'Access'}</span>
          </button>
          <div className="menu-wrap">
            <button className="icon-btn" onClick={() => setMenuOpen((o) => !o)} aria-label="More actions" aria-expanded={menuOpen}>
              <MoreVertical size={20} />
            </button>
            {menuOpen && (
              <>
                <div className="menu-scrim" onClick={() => setMenuOpen(false)} />
                <div className="menu" role="menu">
                  {canEdit && (
                    <button
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        fileInput.current?.click();
                      }}
                    >
                      <FileUp size={16} /> Import file into document
                      <span className="menu-hint">{SUPPORTED_UPLOADS_LABEL}</span>
                    </button>
                  )}
                  <button role="menuitem" onClick={() => (setMenuOpen(false), exportMarkdown(doc.title, html()))}>
                    <Download size={16} /> Download as Markdown
                  </button>
                  <button role="menuitem" onClick={() => (setMenuOpen(false), exportHtml(doc.title, html()))}>
                    <Download size={16} /> Download as HTML
                  </button>
                  <button role="menuitem" onClick={() => (setMenuOpen(false), setTimeout(() => window.print(), 50))}>
                    <Printer size={16} /> Print / Save as PDF
                  </button>
                  <div className="menu-sep" />
                  {doc.role === 'owner' ? (
                    <button role="menuitem" className="danger" onClick={onDelete}>
                      <Trash2 size={16} /> Delete document
                    </button>
                  ) : (
                    <button role="menuitem" className="danger" onClick={onLeave}>
                      <LogOut size={16} /> Leave document
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
          {user && (
            <span className="hide-sm">
              <Avatar user={user} size={32} title={`Signed in as ${user.name}`} />
            </span>
          )}
        </div>
      </header>

      {canEdit && editor && (
        <div className="toolbar-wrap">
          <Toolbar editor={editor} />
        </div>
      )}

      {status === 'conflict' && (
        <div className="banner banner-warn" role="alert">
          <AlertTriangle size={18} />
          <span>
            <strong>{conflictBy}</strong> saved changes while you were editing. Your edits are kept here but not yet saved.
          </span>
          <button className="btn btn-sm" onClick={() => resolveConflict('theirs')}>
            Load their version
          </button>
          <button className="btn btn-sm btn-ghost" onClick={() => resolveConflict('mine')}>
            Keep mine & overwrite
          </button>
        </div>
      )}
      {!canEdit && (
        <div className="banner banner-info">
          <Eye size={18} />
          <span>
            You have view-only access. Ask {doc.owner.name} for edit access.
          </span>
        </div>
      )}

      <main className="doc-canvas" onClick={(e) => e.target === e.currentTarget && editor?.commands.focus('end')}>
        <article className={`page${importing ? ' is-importing' : ''}`}>
          <EditorContent editor={editor} />
          {importing && (
            <div className="page-overlay">
              <Spinner size={22} /> Importing…
            </div>
          )}
        </article>
      </main>

      <footer className="doc-status">
        <span>
          {words.toLocaleString()} {words === 1 ? 'word' : 'words'}
        </span>
        <span>
          Last edited {timeAgo(doc.updatedAt)}
          {doc.updatedBy ? ` by ${doc.updatedBy === user?.name ? 'you' : doc.updatedBy}` : ''}
        </span>
      </footer>

      <input ref={fileInput} type="file" accept={SUPPORTED_UPLOADS} hidden onChange={onImportFile} />
      {shareOpen && <ShareDialog doc={{ ...doc, content: '' }} onClose={() => setShareOpen(false)} onChange={(d) => setDoc((cur) => ({ ...cur, collaborators: d.collaborators }))} />}
    </div>
  );
}

function SaveIndicator({ status, canEdit, onRetry }: { status: SaveStatus; canEdit: boolean; onRetry: () => void }) {
  if (!canEdit) return <span className="save-state">View only</span>;
  switch (status) {
    case 'saving':
      return (
        <span className="save-state">
          <Spinner size={11} /> Saving…
        </span>
      );
    case 'dirty':
      return <span className="save-state">Editing…</span>;
    case 'error':
      return (
        <button className="save-state is-error" onClick={onRetry}>
          <CloudOff size={13} /> Not saved — retrying (click to retry now)
        </button>
      );
    case 'conflict':
      return (
        <span className="save-state is-error">
          <AlertTriangle size={13} /> Conflict
        </span>
      );
    default:
      return (
        <span className="save-state is-saved">
          <Check size={13} /> Saved
        </span>
      );
  }
}

function TitleInput({ doc, canEdit, onRenamed }: { doc: DocDetail; canEdit: boolean; onRenamed: (d: DocDetail) => void }) {
  const toast = useToast();
  const [value, setValue] = useState(doc.title);
  useEffect(() => setValue(doc.title), [doc.title]);

  const commit = async () => {
    const next = value.trim();
    if (next === doc.title) return setValue(doc.title);
    if (!next) {
      setValue(doc.title);
      return toast('A document needs a title.', 'error');
    }
    try {
      const { document } = await api.renameDocument(doc.id, next.slice(0, 200));
      onRenamed(document);
    } catch (err) {
      setValue(doc.title);
      toast(err instanceof ApiError ? err.message : 'Rename failed.', 'error');
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
    if (e.key === 'Escape') {
      setValue(doc.title);
      setTimeout(() => (document.getElementById('doc-title') as HTMLInputElement | null)?.blur());
    }
  };

  return (
    <input
      id="doc-title"
      className="doc-title"
      value={value}
      maxLength={200}
      readOnly={!canEdit}
      onChange={(e) => setValue(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      aria-label="Document title"
      size={Math.max(8, Math.min(value.length + 1, 48))}
    />
  );
}
