import express from 'express';
import { login, logout, me } from '../controllers/auth.controller.js';
import { loginRateLimit } from '../middleware/login-rate-limit.middleware.js';

const router = express.Router();

router.post('/login', loginRateLimit, login);
router.get('/me', me);
router.post('/logout', logout);

export default router;
