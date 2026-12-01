import { query } from '../../config/database.js';
import { cleanupOldNotifications, createNotification, handleNotificationResponse } from './notification.service.js';

export async function listNotifications(request, response, next) {
  try {
    await cleanupOldNotifications();
    const limit = Math.min(Math.max(Number(request.query.limit) || 30, 1), 100);
    const offset = Math.max(Number(request.query.offset) || 0, 0);
    const result = await query(
      `SELECT id, type, title, message, data, read_at, created_at, response, responded_at
       FROM notifications
       WHERE user_id = $1 AND is_deleted = FALSE
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [request.user.sub, limit, offset],
    );
    response.json({ data: result.rows });
  } catch (error) { next(error); }
}

export async function unreadCount(request, response, next) {
  try {
    await cleanupOldNotifications();
    const result = await query(
      'SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND is_deleted = FALSE AND read_at IS NULL',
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
       ORDER BY deleted_at DESC`,
      [request.user.sub],
    );
    response.json({ data: result.rows });
  } catch (error) { next(error); }
}

export async function markRead(request, response, next) {
  try {
    const result = await query(
      'UPDATE notifications SET read_at=COALESCE(read_at,NOW()) WHERE id=$1 AND user_id=$2 AND is_deleted=FALSE RETURNING id, read_at',
      [request.params.id, request.user.sub],
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Notification not found.' });
    response.json({ notification: result.rows[0] });
  } catch (error) { next(error); }
}

export async function markAllRead(request, response, next) {
  try {
    await query(
      'UPDATE notifications SET read_at=NOW() WHERE user_id=$1 AND is_deleted=FALSE AND read_at IS NULL',
      [request.user.sub],
    );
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
    response.json({ trashed: true });
  } catch (error) { next(error); }
}

export async function restoreNotification(request, response, next) {
  try {
    const result = await query(
      'UPDATE notifications SET is_deleted=FALSE, deleted_at=NULL WHERE id=$1 AND user_id=$2 AND is_deleted=TRUE RETURNING id',
      [request.params.id, request.user.sub],
    );
    if (!result.rowCount) return response.status(404).json({ message: 'Trashed notification not found.' });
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
    await query(
      'UPDATE notifications SET is_deleted=TRUE, deleted_at=NOW() WHERE user_id=$1 AND is_deleted=FALSE',
      [request.user.sub],
    );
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
    const decision = String(request.body.decision ?? '').toLowerCase();
    if (!['accept', 'decline'].includes(decision)) return response.status(400).json({ message: 'Decision must be accept or decline.' });
    const found = await query(
      'SELECT * FROM notifications WHERE id=$1 AND user_id=$2 AND is_deleted=FALSE',
      [request.params.id, request.user.sub],
    );
    if (!found.rowCount) return response.status(404).json({ message: 'Notification not found.' });
    await handleNotificationResponse(found.rows[0], decision);
    const result = await query(
      `UPDATE notifications
       SET response=$1, responded_at=NOW(), read_at=COALESCE(read_at,NOW())
       WHERE id=$2 AND user_id=$3
       RETURNING id, response, responded_at, read_at`,
      [decision, request.params.id, request.user.sub],
    );
    response.json({ notification: result.rows[0] });
  } catch (error) { next(error); }
}

export async function testNotification(request, response, next) {
  try {
    const title = typeof request.body.title === 'string' && request.body.title.trim() ? request.body.title.trim() : 'Test notification';
    const message = typeof request.body.message === 'string'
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
