import { query } from '../../config/database.js';
import { MAIN_ADMIN_EMAIL } from '../admin/main-admin.js';
import { featureRequestsChanged } from '../notifications/notification.events.js';

export async function submitFeatureRequest(req, res) {
  const { featureName, description } = req.validated.body;
  const { rows } = await query(
    `INSERT INTO feature_requests (business_id, requester_id, feature_name, description)
     SELECT b.id, b.owner_id, $3, $4 FROM businesses b
     JOIN users u ON u.id = b.owner_id AND u.is_active
     WHERE b.id = $1 AND b.owner_id = $2 AND b.status = 'active'
     RETURNING id, (SELECT id FROM users WHERE email = $5 AND role = 'admin' AND is_active) AS admin_id`,
    [req.params.businessId, req.user.sub, featureName, description, MAIN_ADMIN_EMAIL],
  );
  if (!rows.length) return res.status(404).json({ message: 'Active shop not found for your account.' });
  if (rows[0].admin_id) featureRequestsChanged(rows[0].admin_id);
  res.status(201).json({ id: rows[0].id });
}
