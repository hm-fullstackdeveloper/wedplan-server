/**
 * Authentication & authorization middleware for the WedPlan Express API.
 *
 * ── Authentication bridge (Better Auth ↔ Express) ─────────────────────────
 *
 * Client-এ sign-in করে Better Auth। Better Auth নিজে session token
 * MongoDB-র `session` collection-এ রাখে (`token`, `expiresAt`, `userId`),
 * আর ব্রাউজার cookie-তে সেই token পাঠায়।
 *
 * এই Express server দুই ধাপে যাচাই করে:
 *
 *   1. Cookie-এর নিজের signature — Better Auth-এর নিজের নিয়মে
 *      (`<token>.<HMAC-SHA256>`)। এর জন্য `BETTER_AUTH_SECRET` দুই
 *      service-এ একই, কিন্তু এখান থেকে কোনো token/role তৈরি বা
 *      স্বীকৃতি হয় না — শুধু Better Auth-এর লেখা মিলিয়ে দেখা হয়।
 *   2. MongoDB-র `session` collection-এ token আছে কিনা (সত্যিকার
 *      source of truth), তারপর expiry ও blocked-user check।
 *
 * কোনো নতুন authentication system নেই, আর client-কে নিজের role/id
 * কখনোই বিশ্বাস করা হয় না।
 *
 * ইচ্ছাকৃতভাবে JWT ব্যবহার করা হয়নি:
 *   - Session token DB-তে single source of truth, তাই logout/blocked
 *     সাথে সাথেই effective হয় (JWT revoke করা যায় না)।
 *   - Client-এর কোনো নিজে-তৈরি token বা role কখনোই গ্রহণ করা হয় না।
 *
 * কোনো middleware ছিল না — session/role gate তিনটি route file-এ
 * পুনরাবৃত্তি না করে এখানে একবারে লেখা আছে।
 */

import { createHmac, timingSafeEqual } from 'node:crypto';

import { ObjectId } from 'mongodb';

import { getDB } from '../config/db.js';
import { serverError, unauthorized, forbidden } from '../lib/http.js';

/**
 * Better Auth বিভিন্ন protocol/prefix-এ cookie নাম বদলায়:
 *   http://localhost → `better-auth.session_token`
 *   https            → `__Secure-better-auth.session_token`
 *   কিছু hosting     → `__Host-better-auth.session_token`
 * তিনটাই গ্রহণ করা হয়।
 */
const SESSION_COOKIE_NAMES = [
  '__Secure-better-auth.session_token',
  '__Host-better-auth.session_token',
  'better-auth.session_token',
];

const ROLES = ['customer', 'vendor', 'admin'];

/** ছোট, side-effect মুক্ত cookie parser — বাইরের নির্ভরতা এড়াতে। */
export function parseCookies(header) {
  const cookies = {};

  if (typeof header !== 'string' || header.length === 0) {
    return cookies;
  }

  for (const pair of header.split(';')) {
    const index = pair.indexOf('=');

    if (index <= 0) {
      continue;
    }

    const name = pair.slice(0, index).trim();
    const value = pair.slice(index + 1).trim();

    if (name && !(name in cookies)) {
      try {
        cookies[name] = decodeURIComponent(value);
      } catch {
        cookies[name] = value;
      }
    }
  }

  return cookies;
}

/**
 * Better Auth নিজে cookie-এর মান এভাবে sign করে
 * (better-call `signCookieValue` → `makeSignature`):
 *
 *   <token>.<base64(HMAC-SHA256(BETTER_AUTH_SECRET, token))>
 *
 * ঠিক সেই algorithm দিয়ে এখানে আবার লেখা হয়ে যাচাই করা হয়। শুধু ভাগ
 * করে token বের করে DB-তে খোঁজা — এটাই নয়; signature verify না হলে
 * কোনো cookie গ্রহণই করা হয় না।
 *
 * তুলনা constant-time, তাই সময় মেপে signature মেলানো যায় না।
 * `BETTER_AUTH_SECRET` সার্ভারে সেট না থাকলে fail closed: একবার warning
 * দেখানো হয়, তারপর কোনো signed cookie-ই গ্রহণ করা হয় না (default deny)।
 */
let warnedMissingSecret = false;

function verifyCookieSignature(token, signature) {
  const secret = process.env.BETTER_AUTH_SECRET;

  if (!secret) {
    if (!warnedMissingSecret) {
      warnedMissingSecret = true;
      console.warn(
        '[auth] BETTER_AUTH_SECRET is not set — rejecting every signed session cookie.',
      );
    }

    return false;
  }

  const expected = createHmac('sha256', secret)
    .update(token, 'utf8')
    .digest('base64');

  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(signature, 'utf8');

  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Session token নেওয়া হয় cookie থেকে, না হলে `Authorization: Bearer`
 * header থেকে (server-to-server proxy-র জন্য)। Body-তে কখনো নয়।
 *
 * ফেরত: `{ token }` অথবা `{ status, message }` (401)।
 */
function readSessionCredential(req) {
  const cookies = parseCookies(req.headers?.cookie);

  for (const name of SESSION_COOKIE_NAMES) {
    const value = cookies[name];

    if (!value) {
      continue;
    }

    // Better Auth ঠিক দুই অংশে ভাগ করে। ভাগ একটাই বা একটাও না হলে cookie
    // কখনোই valid হতে পারে না — সেটা unsigned/ভাঙা cookie।
    const parts = value.split('.');

    if (parts.length !== 2 || !parts[0] || !parts[1]) {
      return { status: 401, message: 'Your session cookie is not valid.' };
    }

    const [token, signature] = parts;

    if (!verifyCookieSignature(token, signature)) {
      return { status: 401, message: 'Your session cookie is not valid.' };
    }

    return { token };
  }

  const authorization = req.headers?.authorization;

  // Bearer path-এ signature থাকে না — আগের মতোই শুধু token,
  // তারপর নিচে DB-তে মেলানো হয়।
  if (typeof authorization === 'string' && /^Bearer\s+/i.test(authorization)) {
    return { token: authorization.replace(/^Bearer\s+/i, '').trim() };
  }

  return { status: 401, message: 'Authentication required.' };
}

/**
 * Session token → verified user।
 * ফেরত: `{ user }` অথবা `{ status, message }` (401/403)।
 *
 * শুধু এখানেই identity নির্ধারিত হয় — `req.body` কোনোদিন পড়া হয় না।
 */
export async function resolveSession(req) {
  const credential = readSessionCredential(req);

  if (credential.status) {
    return credential;
  }

  const token = credential.token;

  // Real Better Auth token ৩২ অক্ষরের random string। অসম্ভব দৈর্ঘ্য এড়াতে
  // ছোট একটা bound রাখা হয়েছে — ভুল token দিয়ে DB probe করা যাবে না।
  if (!token || token.length < 16 || token.length > 256) {
    return { status: 401, message: 'Authentication required.' };
  }

  const db = getDB();

  const session = await db.collection('session').findOne({ token });

  if (!session) {
    return { status: 401, message: 'Your session is no longer valid.' };
  }

  if (!session.expiresAt || new Date(session.expiresAt).getTime() <= Date.now()) {
    return { status: 401, message: 'Your session has expired.' };
  }

  const userId = String(session.userId ?? '');

  if (!ObjectId.isValid(userId)) {
    return { status: 401, message: 'Your session is no longer valid.' };
  }

  const user = await db.collection('user').findOne(
    { _id: new ObjectId(userId) },
    {
      projection: {
        _id: 1,
        name: 1,
        email: 1,
        businessName: 1,
        image: 1,
        role: 1,
        isBlocked: 1,
        subscriptionPlan: 1,
        subscriptionExpiresAt: 1,
      },
    },
  );

  if (!user) {
    return { status: 401, message: 'Your session is no longer valid.' };
  }

  if (!ROLES.includes(user.role)) {
    return { status: 401, message: 'Your session is no longer valid.' };
  }

  // Blocked user কোনো protected API-তে ঢুকতে পারবে না।
  if (user.isBlocked === true) {
    return { status: 403, message: 'Your account has been blocked.' };
  }

  return { user };
}

/** সব protected route-এর প্রথম gate: session verified না হলে 401/403। */
export async function requireAuth(req, res, next) {
  try {
    const result = await resolveSession(req);

    if (result.status) {
      // 401 = নেই/মেয়াদোত্তীর্ণ session, 403 = session ঠিক আছে কিন্তু blocked
      return res.status(result.status).send({ error: result.message });
    }

    // identity এখানেই স্থির হয়েছে — পরে কেউ বদলাতে পারবে না
    req.user = result.user;
    next();
  } catch (error) {
    serverError(res, error);
  }
}

/**
 * শুধুমাত্র নির্দিষ্ট role-এর জন্য। `requireAuth`-এর পরে বসাতে হয়।
 *
 *   router.post('/', requireAuth, requireRole('vendor'), handler)
 *
 * - customer → vendor/admin operation করতে পারবে না
 * - vendor    → admin operation করতে পারবে না
 */
export function requireRole(...allowed) {
  const allowedRoles = allowed.flat();

  for (const role of allowedRoles) {
    if (!ROLES.includes(role)) {
      throw new Error(`requireRole: unknown role "${role}"`);
    }
  }

  return (req, res, next) => {
    if (!req.user) {
      return unauthorized(res, 'Authentication required.');
    }

    if (!allowedRoles.includes(req.user.role)) {
      return forbidden(res, 'You do not have permission to do that.');
    }

    next();
  };
}

/**
 * Subscription expiry সব জায়গায় একরকম যাচাই হয় (assignment Phase-4):
 * plan premium + কোনো expiry নেই → active; expiry আছে হলে সেটা এখনো future কিনা।
 */
export function premiumActive(user) {
  if (!user || user.subscriptionPlan !== 'premium') {
    return false;
  }

  if (!user.subscriptionExpiresAt) {
    return true;
  }

  return (
    new Date(user.subscriptionExpiresAt).getTime() > Date.now()
  );
}

/**
 * Free plan — assignment: সর্বোচ্চ ৩টি service।
 *
 * `countManagedServices`: তৈরির সময় rejected বাদে সব গুনা হয়
 *   (pending + approved), তাই এক vendor নিঃশেষে pending বানাতে পারবে না।
 * `countActiveServices`: approval/reactivation-এ প্রকাশিত active
 *   (approved + isActive) গুনা হয় — এটাই assignment-এর "3 active services"।
 *
 * দুটোই plan-based authorization, তাই middleware মডিউলেই রাখা —
 * service route ও admin route দুটোই একই নিয়ম ব্যবহার করে (duplicate logic নয়)।
 */
export async function countManagedServices(vendorId, excludeId = null) {
  const filter = {
    vendorId,
    status: { $ne: 'rejected' },
  };

  if (excludeId) {
    filter._id = { $ne: excludeId };
  }

  return getDB().collection('services').countDocuments(filter);
}

export async function countActiveServices(vendorId, excludeId = null) {
  const filter = {
    vendorId,
    status: 'approved',
    isActive: true,
  };

  if (excludeId) {
    filter._id = { $ne: excludeId };
  }

  return getDB().collection('services').countDocuments(filter);
}
