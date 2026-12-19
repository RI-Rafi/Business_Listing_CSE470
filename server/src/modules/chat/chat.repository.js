import { pool, query } from '../../config/database.js';
import { recordAnalyticsEvents } from '../analytics/analytics.repository.js';
import { sanitizeRichText } from '../notifications/notification.service.js';

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

const CONVERSATION_SELECT = `
  SELECT c.id,
         c.business_id,
         c.product_id,
         c.customer_id,
         c.created_at,
         c.updated_at,
         b.name AS business_name,
         b.owner_id,
         owner_user.full_name AS owner_name,
         customer_user.full_name AS customer_name,
         p.name AS product_name,
         p.price AS product_price,
         lm.body AS last_message,
         lm.created_at AS last_message_at,
         lm.sender_id AS last_sender_id,
         (
           SELECT COUNT(*)::int
           FROM messages m
           WHERE m.conversation_id = c.id
             AND m.sender_id <> $1
             AND m.read_at IS NULL
         ) AS unread_count
  FROM conversations c
  JOIN businesses b ON b.id = c.business_id
  JOIN users owner_user ON owner_user.id = b.owner_id
  LEFT JOIN users customer_user ON customer_user.id = c.customer_id
  LEFT JOIN products p ON p.id = c.product_id
  LEFT JOIN LATERAL (
    SELECT m.body, m.created_at, m.sender_id
    FROM messages m
    WHERE m.conversation_id = c.id
    ORDER BY m.created_at DESC
    LIMIT 1
  ) lm ON TRUE
`;

export async function fetchConversationForMember(conversationId, userId, db = { query }) {
  const result = await db.query(
    `${CONVERSATION_SELECT}
     WHERE c.id = $2
       AND EXISTS (
         SELECT 1 FROM conversation_members cm
         WHERE cm.conversation_id = c.id AND cm.user_id = $1
       )`,
    [userId, conversationId],
  );
  return result.rows[0] || null;
}

export async function listUserConversations(userId, { businessId = '', productId = '' } = {}) {
  const result = await query(
    `${CONVERSATION_SELECT}
     WHERE EXISTS (
       SELECT 1 FROM conversation_members cm
       WHERE cm.conversation_id = c.id AND cm.user_id = $1
     )
       AND ($2 = '' OR c.business_id::text = $2)
       AND ($3 = '' OR c.product_id::text = $3)
     ORDER BY COALESCE(lm.created_at, c.updated_at, c.created_at) DESC`,
    [userId, businessId, productId],
  );
  return result.rows;
}

export async function fetchMessagesAndMarkRead(conversationId, userId, db = { query }) {
  await db.query(
    `UPDATE messages
     SET read_at = NOW()
     WHERE conversation_id = $1 AND sender_id <> $2 AND read_at IS NULL`,
    [conversationId, userId],
  );

  const result = await db.query(
    `SELECT m.id,
            m.conversation_id,
            m.sender_id,
            m.body,
            m.read_at,
            m.created_at,
            u.full_name AS sender_name,
            (m.sender_id = b.owner_id) AS is_owner_sender
     FROM messages m
     JOIN conversations c ON c.id = m.conversation_id
     JOIN businesses b ON b.id = c.business_id
     JOIN users u ON u.id = m.sender_id
     WHERE m.conversation_id = $1
     ORDER BY m.created_at ASC`,
    [conversationId],
  );

  return result.rows;
}

export async function findOrCreateConversation({ businessId, productId = null, customerId }) {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query('BEGIN');
    transactionOpen = true;

    const bizResult = await client.query(
      `SELECT b.id, b.name, b.owner_id
       FROM businesses b
       WHERE b.id = $1 AND b.status = 'active'`,
      [businessId],
    );
    if (!bizResult.rowCount) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return { error: { status: 404, message: 'Business not found.' } };
    }
    const business = bizResult.rows[0];

    if (business.owner_id === customerId) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return { error: { status: 400, message: 'Business owners cannot start a customer chat with themselves.' } };
    }

    if (productId) {
      const productResult = await client.query(
        `SELECT id FROM products WHERE id = $1 AND business_id = $2 AND is_active = TRUE`,
        [productId, businessId],
      );
      if (!productResult.rowCount) {
        await client.query('ROLLBACK');
        transactionOpen = false;
        return { error: { status: 404, message: 'Listed item not found.' } };
      }
    }

    let existing = await client.query(
      productId
        ? `SELECT id FROM conversations WHERE business_id = $1 AND product_id = $2 AND customer_id = $3 LIMIT 1`
        : `SELECT id FROM conversations WHERE business_id = $1 AND product_id IS NULL AND customer_id = $2 LIMIT 1`,
      productId ? [businessId, productId, customerId] : [businessId, customerId],
    );

    let conversationId = existing.rows[0]?.id;
    if (!conversationId) {
      const inserted = await client.query(
        `INSERT INTO conversations (business_id, product_id, customer_id)
         VALUES ($1, $2, $3)
         ON CONFLICT DO NOTHING
         RETURNING id`,
        [businessId, productId, customerId],
      );
      conversationId = inserted.rows[0]?.id;

      if (!conversationId) {
        existing = await client.query(
          productId
            ? `SELECT id FROM conversations WHERE business_id = $1 AND product_id = $2 AND customer_id = $3 LIMIT 1`
            : `SELECT id FROM conversations WHERE business_id = $1 AND product_id IS NULL AND customer_id = $2 LIMIT 1`,
          productId ? [businessId, productId, customerId] : [businessId, customerId],
        );
        conversationId = existing.rows[0]?.id;
      }
    }

    await client.query(
      `INSERT INTO conversation_members (conversation_id, user_id)
       VALUES ($1, $2), ($1, $3)
       ON CONFLICT DO NOTHING`,
      [conversationId, customerId, business.owner_id],
    );

    const conversation = await fetchConversationForMember(conversationId, customerId, client);
    const messages = await fetchMessagesAndMarkRead(conversationId, customerId, client);

    await client.query('COMMIT');
    transactionOpen = false;

    return { conversation, messages };
  } catch (error) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function insertMessage({ conversationId, senderId, body }) {
  const client = await pool.connect();
  let transactionOpen = false;
  try {
    await client.query('BEGIN');
    transactionOpen = true;

    const convResult = await client.query(
      `SELECT c.id, c.business_id, c.product_id, c.customer_id,
              b.name AS business_name, b.owner_id,
              p.name AS product_name,
              u.full_name AS sender_name
       FROM conversations c
       JOIN businesses b ON b.id = c.business_id
       JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $2
       JOIN users u ON u.id = $2
       LEFT JOIN products p ON p.id = c.product_id
       WHERE c.id = $1`,
      [conversationId, senderId],
    );

    if (!convResult.rowCount) {
      await client.query('ROLLBACK');
      transactionOpen = false;
      return { error: { status: 404, message: 'Conversation not found.' } };
    }

    const conv = convResult.rows[0];
    const inserted = await client.query(
      `INSERT INTO messages (conversation_id, sender_id, body)
       VALUES ($1, $2, $3)
       RETURNING id, conversation_id, sender_id, body, read_at, created_at`,
      [conversationId, senderId, body],
    );

    await client.query('UPDATE conversations SET updated_at = NOW() WHERE id = $1', [conversationId]);

    const recipientId = senderId === conv.owner_id ? conv.customer_id : conv.owner_id;
    if (recipientId && recipientId !== senderId) {
      const hasUnreadNotification = await client.query(
        `SELECT 1
         FROM notifications
         WHERE user_id = $1
           AND type = 'chat_message'
           AND is_deleted = FALSE
           AND read_at IS NULL
           AND data->>'conversationId' = $2
         LIMIT 1`,
        [recipientId, conversationId],
      );

      if (!hasUnreadNotification.rowCount) {
        const subject = conv.product_name ? ` about <strong>${escapeHtml(conv.product_name)}</strong>` : '';
        const preview = escapeHtml(body.slice(0, 140));
        const html = sanitizeRichText(
          `<p><strong>${escapeHtml(conv.sender_name)}</strong> sent a message${subject} at ${escapeHtml(conv.business_name)}: "${preview}"</p>`,
        );
        await client.query(
          `INSERT INTO notifications (user_id, type, title, message, data)
           VALUES ($1, 'chat_message', $2, $3, $4)`,
          [
            recipientId,
            `New chat message (${conv.business_name})`.slice(0, 160),
            html,
            JSON.stringify({
              conversationId,
              businessId: conv.business_id,
              productId: conv.product_id,
              senderId,
              senderName: conv.sender_name,
            }),
          ],
        );
      }
    }

    await client.query('COMMIT');
    transactionOpen = false;

    await recordAnalyticsEvents(
      [
        {
          businessId: conv.business_id,
          eventType: 'interaction',
          source: 'item_chat',
          metadata: { action: 'chat_message', productId: conv.product_id || null },
        },
      ],
      { userId: senderId },
    ).catch(() => {});

    return {
      message: {
        ...inserted.rows[0],
        sender_name: conv.sender_name,
        is_owner_sender: senderId === conv.owner_id,
      },
    };
  } catch (error) {
    if (transactionOpen) await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function getChatSummary(userId) {
  const result = await query(
    `SELECT COUNT(*)::int AS count,
            EXISTS(SELECT 1 FROM conversation_members WHERE user_id=$1) AS "hasConversations"
     FROM messages m
     JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = $1
     WHERE m.sender_id <> $1 AND m.read_at IS NULL`,
    [userId],
  );
  return result.rows[0];
}
