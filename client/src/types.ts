export type Role = 'owner' | 'editor' | 'viewer';

export interface User {
  id: string;
  email: string;
  name: string;
  color: string;
}

export interface Collaborator extends User {
  role: 'viewer' | 'editor';
}

export interface DocSummary {
  id: string;
  title: string;
  snippet: string;
  version: number;
  role: Role;
  createdAt: string;
  updatedAt: string;
  updatedBy: string | null;
  owner: User;
  collaborators: Collaborator[];
}

export interface DocDetail extends DocSummary {
  content: string;
}

export interface PresenceInfo {
  viewers: Array<Pick<User, 'id' | 'name' | 'color'> & { mode: 'editing' | 'viewing' }>;
  role: Role;
  version: number;
  title: string;
  updatedAt: string;
  updatedBy: string | null;
}

export interface DemoAccount {
  email: string;
  name: string;
  color: string;
  title: string;
}
