import { Router } from 'express';
import { z } from 'zod';
import { addBookmark, createBusiness, createProduct, decideMarketRequest, deleteBusiness, getBusiness, getFilterOptions, listBusinesses, listMarketItems, listMarketRequests, listMyBusinesses, listMyProducts, removeBookmark, requestMarketItem, requestProduct, saveMarketItems, updateBusiness, updateMarketItem, updateProduct } from './business.controller.js';
import { validate } from '../../middleware/validate.middleware.js';
import { optionalAuth, requireAuth } from '../../middleware/auth.middleware.js';
import { readProductPhotos, listProductPhotos, getProductPhoto } from './product-photos.js';

const router = Router();

const listSchema = z.object({
  query: z.object({
    search: z.string().trim().max(100).optional().default(''),
    category: z.string().trim().max(100).optional().default(''),
    area: z.string().trim().max(100).optional().default(''),
    minPrice: z.coerce.number().min(0).optional(),
    maxPrice: z.coerce.number().min(0).optional(),
    limit: z.coerce.number().int().min(1).max(100).optional().default(20),
    offset: z.coerce.number().int().min(0).optional().default(0),
  }),
});

router.get('/', optionalAuth, validate(listSchema), listBusinesses);
router.get('/mine', requireAuth, listMyBusinesses);
router.get('/filters', getFilterOptions); // must stay above '/:businessId'
router.get('/:businessId', optionalAuth, getBusiness);
router.post('/:businessId/bookmark', requireAuth, addBookmark);
router.delete('/:businessId/bookmark', requireAuth, removeBookmark);
router.post('/', requireAuth, createBusiness);
router.put('/:businessId', requireAuth, updateBusiness);
router.delete('/:businessId', requireAuth, deleteBusiness);
router.get('/:businessId/products', listMyProducts);
router.post('/:businessId/products', requireAuth, readProductPhotos, createProduct);
router.put('/:businessId/products/:productId', requireAuth, readProductPhotos, updateProduct);
router.get('/:businessId/products/:productId/photos', listProductPhotos);
router.get('/:businessId/products/:productId/photos/:position', getProductPhoto);
router.post('/:businessId/products/:itemId/requests', requireAuth, requestProduct);
router.get('/:businessId/market-items', listMarketItems);
router.post('/:businessId/market-items/bulk', requireAuth, saveMarketItems);
router.patch('/:businessId/market-items/:itemId', requireAuth, updateMarketItem);
router.post('/:businessId/market-items/:itemId/requests', requireAuth, requestMarketItem);
router.get('/:businessId/market-requests', requireAuth, listMarketRequests);
router.patch('/:businessId/market-requests/:requestId', requireAuth, decideMarketRequest);

export default router;
