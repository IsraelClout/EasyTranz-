import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users, workspaceDocuments } from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName?: string, photoUrl?: string) {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email, displayName, photoUrl })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, displayName, photoUrl },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database error syncing user:', error);
    throw new Error('Failed to sync authenticated user record.', { cause: error });
  }
}

export async function recordWorkspaceDocument(params: {
  userEmail: string;
  service: 'docs' | 'drive' | 'gmail' | 'forms';
  title: string;
  externalId?: string;
  url?: string;
  details?: string;
}) {
  try {
    const result = await db
      .insert(workspaceDocuments)
      .values({
        userEmail: params.userEmail,
        service: params.service,
        title: params.title,
        externalId: params.externalId,
        url: params.url,
        details: params.details,
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database error recording workspace document:', error);
    throw new Error('Failed to persist workspace document.', { cause: error });
  }
}

export async function listWorkspaceDocuments(userEmail: string) {
  try {
    return await db
      .select()
      .from(workspaceDocuments)
      .where(eq(workspaceDocuments.userEmail, userEmail))
      .orderBy(desc(workspaceDocuments.createdAt))
      .limit(25);
  } catch (error) {
    console.error('Database error listing workspace documents:', error);
    throw new Error('Failed to load workspace documents.', { cause: error });
  }
}
