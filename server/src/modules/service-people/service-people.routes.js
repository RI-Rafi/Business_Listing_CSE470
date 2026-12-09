import { Router } from 'express';
import { requireAuth, optionalAuth } from '../../middleware/auth.middleware.js';
import { getServicePeople, configureServicePeople, assignServicePerson, acceptServicePerson, acceptServiceBooking, bookServicePerson, updateServicePersonStatus, listMyServicePeople, removeServicePerson, getServicePersonStatistics, updateServicePersonWage } from './service-people.controller.js';

const router = Router();
router.get('/service-people/mine', requireAuth, listMyServicePeople);
router.get('/businesses/:businessId/service-people', optionalAuth, getServicePeople);
router.put('/businesses/:businessId/service-people/config', requireAuth, configureServicePeople);
router.post('/businesses/:businessId/service-people', requireAuth, assignServicePerson);
router.delete('/businesses/:businessId/service-people/:id', requireAuth, removeServicePerson);
router.get('/businesses/:businessId/service-people/:id/statistics', requireAuth, getServicePersonStatistics);
router.patch('/businesses/:businessId/service-people/:id/wage', requireAuth, updateServicePersonWage);
router.post('/service-people/:id/accept', requireAuth, acceptServicePerson);
router.post('/service-people/:id/booking/accept', requireAuth, acceptServiceBooking);
router.post('/service-people/:id/book', requireAuth, bookServicePerson);
router.patch('/service-people/:id/status', requireAuth, updateServicePersonStatus);
export default router;
