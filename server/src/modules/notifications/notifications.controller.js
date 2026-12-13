import { query } from '../../config/database.js';
import { cleanupOldNotifications, createNotification, handleNotificationResponse, registerNotificationResponseHandler, sanitizeRichText, withNotificationTransaction } from './notification.service.js';
import { inboxChanged } from './notification.events.js';

export async function listNotifications(request, response, next) {
  try {
    await cleanupOldNotifications();
    const limit = Math.min(Math.max(Number(request.query.limit) || 30, 1), 100);
    const offset = Math.max(Number(request.query.offset) || 0, 0);
    const result = await query(
      `SELECT id, type, title, message, data, read_at, created_at, response, responded_at
       FROM notifications
       WHERE user_id = $1 AND is_deleted = FALSE AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY created_at DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [request.user.sub, limit, offset],
    );
    response.json({ data: result.rows.map((row) => ({ ...row, message: sanitizeRichText(row.message) })) });
  } catch (error) { next(error); }
}

export async function unreadCount(request, response, next) {
  try {
    await cleanupOldNotifications();
    const result = await query(
      `SELECT COUNT(*)::int AS count FROM notifications WHERE user_id=$1 AND is_deleted=FALSE
       AND read_at IS NULL AND (expires_at IS NULL OR expires_at > NOW())`,
      [request.user.sub],
    );
    response.json({ count: result.rows[0].count });
  } catch (error) { next(error); }
}

export async function trashNotifications(request, response, next) {
  try {
    await cleanupOldNotifications();
    const result = await query(
      `SELECT id, type, title, message, data, read_at, created_at, deleted_at
       FROM notifications
       WHERE user_id = $1 AND is_deleted = TRUE
         AND (expires_at IS NULL OR expires_at > NOW())
         AND (deleted_at IS NULL OR deleted_at >= NOW() - INTERVAL '30 days')
       ORDER BY deleted_at DESC`,
      [request.user.sub],
    );
    response.json({ data: result.rows.map((row) => ({ ...row, message: sanitizeRichText(row.message) })) });
  } catch (error) { next(error); }
}

export async function markRead(request, response, next) {
  try {
    const result = await query(
      'UPDATE notifications SET read_at=COALESCE(read_at,NOW()) WHERE id=$1 AND user_id=$2 AND is_deleted=FALSE RETURNING id, read_at',
      [request.params.id, request.user.sub],
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Notification not found.' });
    inboxChanged(request.user.sub);
    response.json({ notification: result.rows[0] });
  } catch (error) { next(error); }
}

export async function markAllRead(request, response, next) {
  try {
    const result = await query(
      'UPDATE notifications SET read_at=NOW() WHERE user_id=$1 AND is_deleted=FALSE AND read_at IS NULL',
      [request.user.sub],
    );
    if (result.rowCount) inboxChanged(request.user.sub);
    response.json({ updated: true });
  } catch (error) { next(error); }
}

export async function trashNotification(request, response, next) {
  try {
    const result = await query(
      'UPDATE notifications SET is_deleted=TRUE, deleted_at=NOW() WHERE id=$1 AND user_id=$2 AND is_deleted=FALSE RETURNING id',
      [request.params.id, request.user.sub],
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Notification not found.' });
    inboxChanged(request.user.sub);
    response.json({ trashed: true });
  } catch (error) { next(error); }
}

export async function restoreNotification(request, response, next) {
  try {
    const result = await query(
      `UPDATE notifications SET is_deleted=FALSE, deleted_at=NULL WHERE id=$1 AND user_id=$2 AND is_deleted=TRUE
       AND (expires_at IS NULL OR expires_at > NOW()) AND (deleted_at IS NULL OR deleted_at >= NOW() - INTERVAL '30 days') RETURNING id`,
      [request.params.id, request.user.sub],
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Trashed notification not found.' });
    inboxChanged(request.user.sub);
    response.json({ restored: true });
  } catch (error) { next(error); }
}

export async function deleteNotification(request, response, next) {
  try {
    const result = await query(
      'DELETE FROM notifications WHERE id=$1 AND user_id=$2 AND is_deleted=TRUE RETURNING id',
      [request.params.id, request.user.sub],
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Trashed notification not found.' });
    response.json({ deleted: true });
  } catch (error) { next(error); }
}

export async function clearNotifications(request, response, next) {
  try {
    const result = await query(
      'UPDATE notifications SET is_deleted=TRUE, deleted_at=NOW() WHERE user_id=$1 AND is_deleted=FALSE',
      [request.user.sub],
    );
    if (result.rowCount) inboxChanged(request.user.sub);
    response.json({ cleared: true });
  } catch (error) { next(error); }
}

export async function deleteTrash(request, response, next) {
  try {
    await cleanupOldNotifications();
    const result = await query(
      'DELETE FROM notifications WHERE user_id=$1 AND is_deleted=TRUE RETURNING id',
      [request.user.sub],
    );
    response.json({ deleted: result.rowCount });
  } catch (error) { next(error); }
}

export async function respondToNotification(request, response, next) {
  try {
    const decision = String(request.body?.decision ?? '').toLowerCase();
    if (!['accept', 'decline'].includes(decision)) return response.status(400).json({ message: 'Decision must be accept or decline.' });
    const notification = await withNotificationTransaction(async (client, writer) => {
      const found = await client.query(
        `SELECT * FROM notifications WHERE id=$1 AND user_id=$2 AND is_deleted=FALSE
         AND (expires_at IS NULL OR expires_at > NOW()) FOR UPDATE`,
        [request.params.id, request.user.sub],
      );
      const item = found.rows[0];
      if (!item) throw Object.assign(new Error('Notification not found.'), { status: 404 });
      if (Array.isArray(item.data?.actions) && !item.data.actions.includes(decision)) {
        throw Object.assign(new Error('This response is unavailable.'), { status: 400 });
      }
      if (item.response === decision) return item;
      if (item.response) throw Object.assign(new Error('You already responded to this notification.'), { status: 409 });
      await handleNotificationResponse(item, decision, client, writer);
      const result = await client.query(
        `UPDATE notifications SET response=$1, responded_at=NOW(), read_at=COALESCE(read_at,NOW())
         WHERE id=$2 RETURNING *`, [decision, item.id],
      );
      writer.changed(item.user_id);
      return result.rows[0];
    });
    response.json({ notification });
  } catch (error) { next(error); }
}

export async function broadcastNotification(request, response) {
  const { businessId, type, title, message, startsAt } = request.validated.body;
  if (startsAt && Date.parse(startsAt) <= Date.now()) {
    return response.status(400).json({ message: 'Choose a future start time for an advance notice.' });
  }
  const sent = await withNotificationTransaction(async (client, writer) => {
    const { rows } = await client.query('SELECT name FROM businesses WHERE id=$1 AND owner_id=$2 FOR SHARE',
      [businessId, request.user.sub]);
    if (!rows.length) throw Object.assign(new Error('Business not found.'), { status: 404 });
    return writer.notifySubscribers({ businessId, type, title, message, data: { businessName: rows[0].name, startsAt } });
  });
  response.status(201).json({ sent });
}

export async function requestFeature(request, response) {
  const { businessId, message } = request.validated.body;
  await withNotificationTransaction(async (client, writer) => {
    const { rows } = await client.query("SELECT name, owner_id FROM businesses WHERE id=$1 AND status='active'", [businessId]);
    const business = rows[0];
    if (!business) throw Object.assign(new Error('Business not found.'), { status: 404 });
    if (business.owner_id === request.user.sub) throw Object.assign(new Error('Choose another shop to request a feature.'), { status: 400 });
    const data = { businessId, businessName: business.name };
    await writer.createNotification({
      userId: business.owner_id, type: 'feature_request', title: 'New feature request', message,
      data: { ...data, requesterId: request.user.sub, actions: ['accept', 'decline'] },
    });
    await writer.createNotification({
      userId: request.user.sub, type: 'feature_request_confirmation', title: 'Feature request received', message, data,
    });
  });
  response.status(201).json({ sent: true });
}

registerNotificationResponseHandler('feature_request', async (item, decision, _client, writer) => {
  const { requesterId, businessId, businessName } = item.data;
  await writer.createNotification({
    userId: requesterId, type: 'feature_request_confirmation',
    title: decision === 'accept' ? 'Feature request accepted' : 'Feature request declined',
    message: item.message, data: { businessId, businessName },
  });
});

export async function testNotification(request, response, next) {
  try {
    const title = typeof request.body?.title === 'string' && request.body.title.trim() ? request.body.title.trim() : 'Test notification';
    const message = typeof request.body?.message === 'string'
      ? request.body.message
      : '<p><strong>Welcome!</strong> This is a rich-text notification.</p>';
    const notification = await createNotification({
      userId: request.user.sub,
      type: 'test',
      title,
      message,
      data: { actions: ['accept', 'decline'] },
    });
    response.status(201).json({ notification });
  } catch (error) { next(error); }
}
