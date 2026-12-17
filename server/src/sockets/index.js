'use strict';
/**
 * Socket.IO: authenticated with the same JWT access token as the REST API.
 * Rooms: user:<id> (own events), monitor:all (supervisors with full scope), monitor:team:<teamId> (team leaders).
 */
const { Server } = require('socket.io');
const config = require('../config');
const authService = require('../services/authService');
const { realtime, scopeOf } = require('../services/core');
const m = require('../models');

function attachSockets(httpServer) {
  const io = new Server(httpServer, { cors: { origin: config.corsOrigins, credentials: true }, path: '/socket.io' });
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth && socket.handshake.auth.token;
      const payload = authService.verifyAccess(token);
      const auth = await authService.loadAuthUser(payload.sub);
      if (!auth || auth.user.status !== 'active') return next(new Error('unauthorized'));
      socket.data.user = { id: auth.user.id, permissions: auth.permissions, teamId: auth.user.team_id };
      return next();
    } catch { return next(new Error('unauthorized')); }
  });
  io.on('connection', async (socket) => {
    const u = socket.data.user;
    socket.join(`user:${u.id}`);
    if (u.permissions.has('monitoring.view')) {
      if (scopeOf(u, 'calls') === 'all') socket.join('monitor:all');
      else {
        const teams = await m.Team.findAll({ where: { leader_user_id: u.id }, attributes: ['id'] });
        teams.forEach((t) => socket.join(`monitor:team:${t.id}`));
      }
    }
    socket.on('ping:client', (cb) => typeof cb === 'function' && cb({ t: Date.now() }));
  });
  realtime.attach(io);
  return io;
}

module.exports = { attachSockets };
