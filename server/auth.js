import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { isDuplicate } from './db.js';
import { ApiError } from './errors.js';
import { RateLimiter } from './rateLimit.js';

// scrypt runs on Node's thread pool, so a burst of sign-ups does not delay the live feed.
const scryptAsync = promisify(scrypt);

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, 32);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'hex'));
  return timingSafeEqual(hash, await scryptAsync(password, salt, 32));
}

const email = z.string().trim().toLowerCase().email().max(200);
export const signupBody = z.object({
  email,
  password: z.string().min(6, 'Password must be at least 6 characters').max(200),
  name: z.string().trim().min(1, 'Name is required').max(40),
});
export const loginBody = z.object({ email, password: z.string().min(1).max(200) });

const publicUser = (u) => ({ id: String(u._id), email: u.email, name: u.name, role: u.role });

export async function createAuth({ store, config }) {
  const failedLogins = new RateLimiter(10, 15 * 60_000);
  // Compared against when the email is unknown, so both cases take the same time
  const dummyHash = await hashPassword('no such user');

  const session = (user) => ({
    token: jwt.sign({ sub: String(user._id) }, config.jwtSecret, { algorithm: 'HS256', expiresIn: '7d' }),
    user: publicUser(user),
  });

  // The role is read from the database on every request, never from the client or the token.
  async function userFromRequest(req) {
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) return null;
    try {
      const { sub } = jwt.verify(token, config.jwtSecret, { algorithms: ['HS256'] });
      return await store.users.findOne({ _id: new ObjectId(sub) });
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) return null;
      throw error;
    }
  }

  return {
    async signup({ email, password, name }) {
      const user = { email, name, role: 'fan', passwordHash: await hashPassword(password), createdAt: new Date() };
      try {
        await store.users.insertOne(user);
      } catch (error) {
        if (isDuplicate(error)) throw new ApiError(409, 'email_taken', 'That email already has an account. Log in instead.');
        throw error;
      }
      return session(user);
    },

    async login({ email, password }, ip) {
      const key = `${email}|${ip}`;
      if (failedLogins.blocked(key)) throw new ApiError(429, 'too_many_logins', 'Too many wrong passwords. Try again in 15 minutes.');
      const user = await store.users.findOne({ email });
      const ok = await verifyPassword(password, user?.passwordHash ?? dummyHash);
      if (!user || !ok) {
        failedLogins.hit(key);
        throw new ApiError(401, 'bad_credentials', 'Wrong email or password.');
      }
      return session(user);
    },

    /** Creates or updates the one admin account from environment variables. */
    async seedAdmin() {
      if (!config.adminEmail || !config.adminPassword) return;
      await store.users.updateOne(
        { email: config.adminEmail.trim().toLowerCase() },
        {
          $set: { role: 'admin', passwordHash: await hashPassword(config.adminPassword) },
          $setOnInsert: { name: 'Match admin', createdAt: new Date() },
        },
        { upsert: true },
      );
    },

    async optionalUser(req, _res, next) {
      req.user = await userFromRequest(req);
      next();
    },
    async requireUser(req, _res, next) {
      req.user = await userFromRequest(req);
      if (!req.user) throw new ApiError(401, 'login_required', 'Log in to continue.');
      next();
    },
    requireAdmin(req, _res, next) {
      if (req.user.role !== 'admin') throw new ApiError(403, 'admin_only', 'Only an admin can do this.');
      next();
    },
    publicUser,
  };
}
