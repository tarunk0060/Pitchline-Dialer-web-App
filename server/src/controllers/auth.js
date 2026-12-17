'use strict';
const config = require('../config');
const v = require('../validators');
const { ok, ApiError } = require('../utils');
const authService = require('../services/authService');
const { requireCsrfHeader, authLimiter } = require('../middleware');
const m = require('../models');

const COOKIE = 'bd_refresh';
const cookieOpts = () => ({ httpOnly: true, secure: config.cookieSecure, sameSite: 'strict', path: '/api/auth', maxAge: config.jwt.refreshTtlDays * 86400000 });
const meta = (req) => ({ ip: req.ip, userAgent: req.get('user-agent') });

module.exports = [
  {
    method: 'post', path: '/login', auth: false, pre: [authLimiter], body: v.auth.login, summary: 'Sign in (sets an httpOnly refresh cookie, returns an access token)',
    async handler(req, res) {
      const r = await authService.login(req.body.email, req.body.password, meta(req));
      res.cookie(COOKIE, r.refreshToken, cookieOpts());
      ok(res, { accessToken: r.accessToken, user: r.user });
    },
  },
  {
    method: 'post', path: '/refresh', auth: false, pre: [requireCsrfHeader], summary: 'Rotate the refresh cookie and get a new access token (header X-Requested-With: XMLHttpRequest)',
    async handler(req, res) {
      try {
        const r = await authService.refresh(req.cookies[COOKIE]);
        res.cookie(COOKIE, r.refreshToken, cookieOpts());
        ok(res, { accessToken: r.accessToken, user: r.user });
      } catch (err) { res.clearCookie(COOKIE, { path: '/api/auth' }); throw err; }
    },
  },
  {
    method: 'post', path: '/logout', summary: 'Sign out: revokes the refresh token, ends the session and sets the agent offline',
    async handler(req, res) {
      await authService.logout(req.user.sessionUuid);
      res.clearCookie(COOKIE, { path: '/api/auth' });
      ok(res, { loggedOut: true });
    },
  },
  {
    method: 'get', path: '/me', summary: 'Current user profile and permissions',
    async handler(req, res) { ok(res, authService.profile(req.user.model, req.user.permissions)); },
  },
  {
    method: 'post', path: '/forgot-password', auth: false, pre: [authLimiter], body: v.auth.forgot, summary: 'Request a password reset link (always returns the same response)',
    async handler(req, res) {
      const r = await authService.forgotPassword(req.body.email, meta(req));
      ok(res, {
        message: 'If an active account exists for this email, a reset link has been generated. Contact your administrator if you do not receive it.',
        ...(config.env === 'development' && r.url ? { devResetUrl: r.url } : {}),
      });
    },
  },
  {
    method: 'post', path: '/reset-password', auth: false, pre: [authLimiter], body: v.auth.reset, summary: 'Set a new password using a reset token',
    async handler(req, res) { await authService.resetPassword(req.body.token, req.body.password); ok(res, { reset: true }); },
  },
  {
    method: 'post', path: '/change-password', body: v.auth.change, summary: 'Change own password',
    async handler(req, res) { await authService.changePassword(req.user.id, req.body.currentPassword, req.body.newPassword); ok(res, { changed: true }); },
  },
  {
    method: 'put', path: '/preferences', body: v.auth.preferences, summary: 'Save personal UI and calling preferences',
    async handler(req, res) {
      const u = await m.User.findByPk(req.user.id);
      if (!u) throw ApiError.notFound();
      await u.update({ preferences: { ...(u.preferences || {}), ...req.body } });
      ok(res, u.preferences);
    },
  },
].map((r) => ({ ...r, tag: 'Auth' }));
