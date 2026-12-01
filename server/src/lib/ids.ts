import { randomBytes } from 'node:crypto';

/** URL-safe, unguessable id (~72 bits). Used for documents so links can't be enumerated. */
export const newId = (bytes = 9) => randomBytes(bytes).toString('base64url');
