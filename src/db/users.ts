import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import { users, workspaceDocuments, revokedFirebaseTokens } from './schema.ts';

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
    console.error('Database error syncing user:', error instanceof Error ? error.message : error);
    throw new Error('Failed to sync authenticated user record.', { cause: error });
  }
}

export async function recordWorkspaceDocument(params: {
  ownerUid: string;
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
        ownerUid: params.ownerUid,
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
    console.error('Database error recording workspace document:', error instanceof Error ? error.message : error);
    throw new Error('Failed to persist workspace document.', { cause: error });
  }
}

export async function listWorkspaceDocuments(ownerUid: string) {
  try {
    return await db
      .select()
      .from(workspaceDocuments)
      .where(eq(workspaceDocuments.ownerUid, ownerUid))
      .orderBy(desc(workspaceDocuments.createdAt))
      .limit(25);
  } catch (error) {
    console.error('Database error listing workspace documents:', error instanceof Error ? error.message : error);
    throw new Error('Failed to load workspace documents.', { cause: error });
  }
}

export async function revokeFirebaseUserTokens(uid: string, revokedAfterMs: number = Date.now()): Promise<void> {
  await db
    .insert(revokedFirebaseTokens)
    .values({
      uid,
      revokedAfterMs: String(revokedAfterMs),
      updatedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: revokedFirebaseTokens.uid,
      set: {
        revokedAfterMs: String(revokedAfterMs),
        updatedAt: new Date(),
      },
    });
}

export async function getFirebaseTokenRevocationMs(uid: string): Promise<number | null> {
  const rows = await db
    .select()
    .from(revokedFirebaseTokens)
    .where(eq(revokedFirebaseTokens.uid, uid))
    .limit(1);
  if (!rows[0]) return null;
  const parsed = Number(rows[0].revokedAfterMs);
  return Number.isFinite(parsed) ? parsed : null;
}
