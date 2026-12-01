import type { DemoAccount, DocDetail, DocSummary, PresenceInfo, User } from './types';

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code: string,
    public details?: any,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const isForm = init.body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      credentials: 'same-origin',
      ...init,
      headers: isForm ? init.headers : { 'Content-Type': 'application/json', ...init.headers },
    });
  } catch {
    throw new ApiError(0, 'Can’t reach the server. Check your connection and try again.', 'network');
  }
  if (res.status === 204) return undefined as T;
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = body?.error;
    throw new ApiError(res.status, err?.message ?? `Request failed (${res.status})`, err?.code ?? 'error', err?.details);
  }
  return body as T;
}

const json = (method: string, body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});

const fileForm = (file: File) => {
  const form = new FormData();
  form.append('file', file);
  return { method: 'POST', body: form } satisfies RequestInit;
};

export const api = {
  demoAccounts: () => request<{ accounts: DemoAccount[]; password?: string }>('/auth/demo-accounts'),
  login: (email: string, password: string) => request<{ user: User }>('/auth/login', json('POST', { email, password })),
  logout: () => request<void>('/auth/logout', json('POST')),
  me: () => request<{ user: User }>('/auth/me'),

  users: () => request<{ users: User[] }>('/users'),

  listDocuments: () => request<{ owned: DocSummary[]; shared: DocSummary[] }>('/documents'),
  createDocument: (title?: string) => request<{ document: DocDetail }>('/documents', json('POST', { title })),
  getDocument: (id: string) => request<{ document: DocDetail }>(`/documents/${id}`),
  renameDocument: (id: string, title: string) =>
    request<{ document: DocDetail }>(`/documents/${id}`, json('PATCH', { title })),
  saveContent: (id: string, content: string, baseVersion: number) =>
    request<{ document: DocDetail }>(`/documents/${id}`, json('PATCH', { content, baseVersion })),
  deleteDocument: (id: string) => request<void>(`/documents/${id}`, json('DELETE')),

  importAsDocument: (file: File) => request<{ document: DocDetail }>('/documents/import', fileForm(file)),
  convertFile: (file: File) => request<{ title: string; html: string }>('/documents/convert', fileForm(file)),

  share: (id: string, email: string, role: 'viewer' | 'editor') =>
    request<{ document: DocDetail }>(`/documents/${id}/shares`, json('POST', { email, role })),
  updateShare: (id: string, userId: string, role: 'viewer' | 'editor') =>
    request<{ document: DocDetail }>(`/documents/${id}/shares/${userId}`, json('PATCH', { role })),
  removeShare: (id: string, userId: string) => request<void>(`/documents/${id}/shares/${userId}`, json('DELETE')),

  presence: (id: string, mode: 'editing' | 'viewing') =>
    request<PresenceInfo>(`/documents/${id}/presence`, json('POST', { mode })),
  leave: (id: string) => {
    // keepalive lets this fire while the page is unloading
    fetch(`/api/documents/${id}/presence`, { method: 'DELETE', keepalive: true, credentials: 'same-origin' }).catch(() => {});
  },
};

export const SUPPORTED_UPLOADS = '.txt,.md,.markdown,.docx';
export const SUPPORTED_UPLOADS_LABEL = '.txt, .md, .docx · up to 5 MB';
