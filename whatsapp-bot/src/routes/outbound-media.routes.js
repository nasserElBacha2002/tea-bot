import express from 'express';
import {
  headOutboundMedia,
  streamOutboundMedia,
} from '../controllers/outbound-media.controller.js';

const router = express.Router();

router.head('/outbound/:filename/:token', headOutboundMedia);
router.get('/outbound/:filename/:token', streamOutboundMedia);
router.head('/outbound/:token', headOutboundMedia);
router.get('/outbound/:token', streamOutboundMedia);

export default router;
