import { pool } from '../../database/pool.js';

export interface UserEntity {
  id: string;
  username: string;
  password_hash: string;
  created_at: Date;
}

export interface PublicUserEntity {
  id: string;
  username: string;
  created_at: Date;
}

export interface IAuthRepository {
  findByUsername(username: string): Promise<UserEntity | null>;
  findPublicById(id: string): Promise<PublicUserEntity | null>;
}

export class AuthRepository implements IAuthRepository {
  async findByUsername(username: string): Promise<UserEntity | null> {
    const result = await pool.query<UserEntity>(
      `
      SELECT id, username, password_hash, created_at
      FROM users
      WHERE username = $1
      LIMIT 1
      `,
      [username]
    );
    return result.rows[0] ?? null;
  }

  async findPublicById(id: string): Promise<PublicUserEntity | null> {
    const result = await pool.query<PublicUserEntity>(
      `
      SELECT id, username, created_at
      FROM users
      WHERE id = $1
      LIMIT 1
      `,
      [id]
    );
    return result.rows[0] ?? null;
  }
}

export const authRepository = new AuthRepository();
