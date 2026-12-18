import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Pool } from "pg";

@Injectable()
export class IdentityRepository implements OnModuleInit, OnModuleDestroy {
  private readonly pool = new Pool({
    connectionString: process.env.DATABASE_URL,
  });

  async onModuleInit() {
    await this.pool.query(`
      CREATE TABLE IF NOT EXISTS identity.users (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        email text UNIQUE NOT NULL,
        password_hash text NOT NULL,
        name text NOT NULL,
        status text NOT NULL DEFAULT 'active',
        email_verified_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        updated_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS identity.sessions (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
        expires_at timestamptz NOT NULL,
        revoked_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS identity.password_reset_requests (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        user_id uuid NOT NULL REFERENCES identity.users(id) ON DELETE CASCADE,
        token_hash text NOT NULL,
        expires_at timestamptz NOT NULL,
        consumed_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS identity.platform_admins (
        user_id uuid PRIMARY KEY REFERENCES identity.users(id) ON DELETE CASCADE,
        created_at timestamptz NOT NULL DEFAULT now()
      );
      CREATE TABLE IF NOT EXISTS identity.platform_admin_bootstrap (
        singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
        used_by uuid NOT NULL REFERENCES identity.users(id),
        used_at timestamptz NOT NULL DEFAULT now()
      );
    `);
  }

  async onModuleDestroy() {
    await this.pool.end();
  }

  async findUserByEmail(email: string) {
    const result = await this.pool.query(
      "SELECT id, email, password_hash, name, status, email_verified_at FROM identity.users WHERE lower(email) = lower($1)",
      [email],
    );
    return result.rows[0] ?? null;
  }

  async findUserById(id: string) {
    const result = await this.pool.query(
      "SELECT id, email, name, status, email_verified_at FROM identity.users WHERE id = $1",
      [id],
    );
    return result.rows[0] ?? null;
  }

  async platformRolesForUser(userId: string) {
    const result = await this.pool.query(
      `SELECT 'superadmin' AS role FROM identity.platform_admins WHERE user_id=$1`,
      [userId],
    );
    return result.rows.map((row) => row.role as string);
  }

  async addFirstPlatformAdmin(userId: string) {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const claim = await client.query(
        `INSERT INTO identity.platform_admin_bootstrap(singleton,used_by)
         SELECT true,$1
         WHERE NOT EXISTS (SELECT 1 FROM identity.platform_admins)
         ON CONFLICT (singleton) DO NOTHING
         RETURNING singleton`,
        [userId],
      );
      if (!claim.rowCount) {
        await client.query("ROLLBACK");
        return false;
      }
      await client.query(
        "INSERT INTO identity.platform_admins(user_id) VALUES($1)",
        [userId],
      );
      await client.query("COMMIT");
      return true;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async createUser(email: string, passwordHash: string, name: string) {
    const result = await this.pool.query(
      "INSERT INTO identity.users(email,password_hash,name) VALUES(lower($1),$2,$3) RETURNING id,email,name,status,created_at",
      [email, passwordHash, name],
    );
    return result.rows[0];
  }

  async deleteUser(userId: string) {
    await this.pool.query("DELETE FROM identity.users WHERE id=$1", [userId]);
  }

  async updatePassword(userId: string, passwordHash: string) {
    await this.pool.query(
      "UPDATE identity.users SET password_hash=$2, updated_at=now() WHERE id=$1",
      [userId, passwordHash],
    );
  }

  async createSession(userId: string, expiresAt: Date) {
    const result = await this.pool.query(
      "INSERT INTO identity.sessions(user_id,expires_at) VALUES($1,$2) RETURNING id",
      [userId, expiresAt],
    );
    return result.rows[0].id as string;
  }

  async revokeSession(sessionId: string, userId: string) {
    await this.pool.query(
      "UPDATE identity.sessions SET revoked_at=now() WHERE id=$1 AND user_id=$2",
      [sessionId, userId],
    );
  }

  async createPasswordReset(userId: string, tokenHash: string, expiresAt: Date) {
    await this.pool.query(
      "INSERT INTO identity.password_reset_requests(user_id,token_hash,expires_at) VALUES($1,$2,$3)",
      [userId, tokenHash, expiresAt],
    );
  }

  async consumePasswordReset(tokenHash: string) {
    const result = await this.pool.query(
      `UPDATE identity.password_reset_requests
       SET consumed_at=now()
       WHERE token_hash=$1 AND consumed_at IS NULL AND expires_at > now()
       RETURNING user_id`,
      [tokenHash],
    );
    return result.rows[0]?.user_id as string | undefined;
  }
}
