import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { addBookmark, listBookmarkIds, listBookmarks, removeBookmark } from './bookmarks.controller.js';

const router = Router();

router.use(requireAuth);
router.get('/ids', listBookmarkIds);
router.get('/', listBookmarks);
router.post('/:businessId', addBookmark);
router.delete('/:businessId', removeBookmark);

export default router;
