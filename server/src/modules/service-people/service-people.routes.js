import { Router } from 'express';
import { requireAuth, optionalAuth } from '../../middleware/auth.middleware.js';
import { getServicePeople, configureServicePeople, assignServicePerson, acceptServicePerson, bookServicePerson, updateServicePersonStatus, listMyServicePeople } from './service-people.controller.js';

const router = Router();
router.get('/service-people/mine', requireAuth, listMyServicePeople);
router.get('/businesses/:businessId/service-people', optionalAuth, getServicePeople);
router.put('/businesses/:businessId/service-people/config', requireAuth, configureServicePeople);
router.post('/businesses/:businessId/service-people', requireAuth, assignServicePerson);
router.post('/service-people/:id/accept', requireAuth, acceptServicePerson);
router.post('/service-people/:id/book', requireAuth, bookServicePerson);
router.patch('/service-people/:id/status', requireAuth, updateServicePersonStatus);
export default router;
