import { ArrowRight, FileUp, Share2, Sparkles } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { api, ApiError } from '../api';
import { useAuth } from '../auth';
import { Avatar, Logo, Spinner } from '../components/ui';
import type { DemoAccount } from '../types';

export default function LoginPage() {
  const { login } = useAuth();
  const [accounts, setAccounts] = useState<DemoAccount[]>([]);
  const [demoPassword, setDemoPassword] = useState<string | undefined>();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api
      .demoAccounts()
      .then((r) => {
        setAccounts(r.accounts);
        setDemoPassword(r.password);
      })
      .catch(() => {});
  }, []);

  const signIn = async (e: string, p: string, key: string) => {
    setError(null);
    setBusy(key);
    try {
      await login(e, p);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed.');
      setBusy(null);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return setError('Enter your email and password.');
    void signIn(email.trim(), password, 'form');
  };

  return (
    <div className="login">
      <aside className="login-brand">
        <Logo size={34} />
        <div className="login-pitch">
          <h1>Shared docs, without the friction.</h1>
          <p>A lightweight editor for teams: write with rich formatting, import existing files, and share with exactly the right people.</p>
          <ul>
            <li>
              <Sparkles size={18} /> Rich-text editing with autosave
            </li>
            <li>
              <FileUp size={18} /> Import .txt, .md and .docx
            </li>
            <li>
              <Share2 size={18} /> Owner / editor / viewer sharing
            </li>
          </ul>
        </div>
        <span className="login-foot">Built for the Ajaia full-stack assignment</span>
      </aside>

      <main className="login-panel">
        <div className="login-card">
          <h2>Sign in</h2>
          {accounts.length > 0 && (
            <>
              <p className="muted">Pick a demo teammate — open a second browser (or incognito window) as another user to try sharing.</p>
              <div className="demo-accounts">
                {accounts.map((a) => (
                  <button key={a.email} className="demo-account" onClick={() => signIn(a.email, demoPassword ?? '', a.email)} disabled={!!busy}>
                    <Avatar user={a} size={40} />
                    <span className="demo-text">
                      <strong>{a.name}</strong>
                      <span className="muted small">
                        {a.title} · {a.email}
                      </span>
                    </span>
                    {busy === a.email ? <Spinner size={16} /> : <ArrowRight size={18} className="demo-arrow" />}
                  </button>
                ))}
              </div>
              <div className="divider">
                <span>or with email</span>
              </div>
            </>
          )}
          <form onSubmit={onSubmit} className="login-form" noValidate>
            <label>
              Email
              <input className="input" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
            </label>
            <label>
              Password
              <input className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </label>
            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <button className="btn btn-primary btn-block" disabled={!!busy}>
              {busy === 'form' ? <Spinner size={16} /> : null} Sign in
            </button>
            {demoPassword && <p className="muted small center">Demo password for all accounts: <code>{demoPassword}</code></p>}
          </form>
        </div>
      </main>
    </div>
  );
}
