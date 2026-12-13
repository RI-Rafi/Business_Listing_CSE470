import { withNotificationTransaction } from '../notifications/notification.service.js';
import { placeItemRequest } from '../businesses/business.controller.js';
import { reserveServicePerson } from '../service-people/service-people.controller.js';

// Claim, fulfill, and clear one confirmed plan in the same transaction.
export async function processNextBooking() {
  return withNotificationTransaction(async (db, writer) => {
    const { rows } = await db.query(
      `SELECT s.*, b.name, b.status, b.owner_id, s.booking_at < NOW() - INTERVAL '2 minutes' AS missed
       FROM business_subscriptions s JOIN businesses b ON b.id=s.business_id
       WHERE s.booking_at <= NOW() ORDER BY s.booking_at LIMIT 1 FOR UPDATE OF s SKIP LOCKED`);
    const plan = rows[0];
    if (!plan) return false;

    const results = [];
    if (plan.missed) results.push('The booking time passed while the booking service was unavailable.');
    else if (plan.status !== 'active' || plan.owner_id === plan.customer_id) results.push('This shop is unavailable for booking.');
    else {
      for (const item of plan.booking_items) {
        try {
          if (item.kind === 'product') {
            await placeItemRequest(db, writer, {
              customerId: plan.customer_id, businessId: plan.business_id,
              itemId: item.id, quantity: item.quantity, requireAvailableStock: true,
            });
            results.push(`Requested ${item.quantity} × ${item.name}.`);
          } else {
            await reserveServicePerson(db, writer, plan.customer_id, item.id, plan.business_id);
            results.push(`Requested ${item.name}. The provider has two minutes to accept.`);
          }
        } catch (error) {
          if (![400, 404, 409].includes(error.status)) throw error;
          results.push(`${item.name}: ${error.message}`);
        }
      }
    }
    await db.query("UPDATE business_subscriptions SET booking_at=NULL, booking_items='[]' WHERE business_id=$1 AND customer_id=$2",
      [plan.business_id, plan.customer_id]);
    await writer.createNotification({
      userId: plan.customer_id, type: 'subscription_booking', title: 'Automatic booking result',
      message: results.map(line => line.replaceAll('&', '&amp;').replaceAll('<', '&lt;')).join('<br>'),
      data: { businessId: plan.business_id, businessName: plan.name },
    });
    return true;
  });
}

export function startBookingWorker() {
  async function run() {
    try {
      while (await processNextBooking()) { /* drain due plans */ }
    } catch (error) {
      console.error('Could not process automatic bookings:', error.message);
    } finally {
      setTimeout(run, 15000).unref();
    }
  }
  run();
}
