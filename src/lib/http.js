/**
 * Shared HTTP response helpers for the WedPlan Express API.
 *
 * সব error response-এ `error` key থাকে এবং success response-এ `message` —
 * কারণ Next.js client-এর components ঠিক এই দুটো key পড়ে
 * (`data.error` failure-এ, `data.message` success-এ)।
 *
 * Internal error message কখনো client-কে পাঠানো হয় না — production-এ
 * `error.message` leak করা হলে DB/schema detail বের হয়ে যায়।
 */

import { ObjectId } from 'mongodb';

export function ok(res, body = {}, status = 200) {
  return res.status(status).send({ success: true, ...body });
}

export function sendError(res, status, message) {
  return res.status(status).send({ error: message });
}

export function badRequest(res, message = 'Bad request') {
  return sendError(res, 400, message);
}

export function unauthorized(res, message = 'Unauthorized') {
  return sendError(res, 401, message);
}

export function forbidden(res, message = 'Forbidden') {
  return sendError(res, 403, message);
}

export function notFound(res, message = 'Not found') {
  return sendError(res, 404, message);
}

export function conflict(res, message = 'Conflict') {
  return sendError(res, 409, message);
}

/**
 * যেকোনো unexpected error → generic 500।
 * Raw `error.message` শুধু server log-এ যায়, response-এ নয়।
 */
export function serverError(res, error) {
  console.error('[wedplan-server]', error);
  return sendError(res, 500, 'Something went wrong');
}

/**
 * Service list-এর সঙ্গে vendor-এর public তথ্য জোড়া লাগানো (একটাই query)।
 *
 * এখানে থাকাটাই ইচ্ছাকৃত: projection না থাকলে password/token/credential
 * সরাসরি response-এ চলে যেত, তাই public payload গঠনের একটাই জায়গা —
 * service route ও admin route দুটোই এটাই ব্যবহার করে (duplicate নয়)।
 */
export async function attachPublicVendors(db, services) {
  if (!Array.isArray(services) || services.length === 0) {
    return [];
  }

  const { ObjectId } = await import('mongodb');

  const vendorIds = [];
  const seen = new Set();

  for (const service of services) {
    const id = String(service?.vendorId ?? '');

    if (ObjectId.isValid(id) && !seen.has(id)) {
      seen.add(id);
      vendorIds.push(new ObjectId(id));
    }
  }

  const vendors = vendorIds.length
    ? await db
        .collection('user')
        .find({ _id: { $in: vendorIds } })
        .project({ name: 1, businessName: 1, email: 1, image: 1, _id: 1 })
        .toArray()
    : [];

  const vendorMap = new Map(vendors.map((vendor) => [String(vendor._id), vendor]));

  return services.map((service) => ({
    ...service,
    vendor: vendorMap.get(String(service?.vendorId ?? "")) ?? null,
  }));
}
