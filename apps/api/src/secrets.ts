import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { appSecrets, type Database } from '@12for12/db';

/**
 * Lê um segredo do banco; se ainda não existir, gera 32 bytes aleatórios e grava.
 * Duas instâncias que sobem juntas não brigam: a segunda inserção é ignorada e
 * as duas leem o mesmo valor.
 */
export async function loadOrCreateSecret(db: Database, name: string): Promise<string> {
  const read = async () =>
    (await db.select({ value: appSecrets.value }).from(appSecrets).where(eq(appSecrets.name, name)))[0]?.value;

  const existing = await read();
  if (existing) return existing;

  await db
    .insert(appSecrets)
    .values({ name, value: randomBytes(32).toString('base64url') })
    .onConflictDoNothing();
  const created = await read();
  if (!created) throw new Error(`Não foi possível gravar o segredo ${name}`);
  return created;
}
