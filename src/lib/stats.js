/**
 * Booking status aggregation — একটাই implementation।
 *
 * `/bookings/counts` (dashboard) আর `/vendor/stats` (vendor dashboard)
 * দুটোই এটাই ব্যবহার করে, তাই "pending কত" হিসাব দুই জায়গায় আলাদা করে
 * লেখা হয়নি (duplicate business logic নয়)।
 */

import { getDB } from '../config/db.js';

export async function countBookingsByStatus(match = {}) {
  const grouped = await getDB()
    .collection('bookings')
    .aggregate([{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }])
    .toArray();

  const counts = {
    total: 0,
    pending: 0,
    accepted: 0,
    rejected: 0,
    cancelled: 0,
  };

  for (const row of grouped) {
    const status = String(row._id ?? '').toLowerCase();
    const count = Number(row.count ?? 0);

    counts.total += count;

    if (status === 'pending') counts.pending += count;
    if (status === 'accepted') counts.accepted += count;
    if (status === 'rejected') counts.rejected += count;
    if (status === 'cancelled') counts.cancelled += count;
  }

  return counts;
}
