const jwt = require('jsonwebtoken');
const User = require('../models/User');

/**
 * Wires up Socket.IO. Every socket must present the same JWT used for the
 * REST API (sent as `auth: { token }` from the client). Admin sockets join
 * an 'admins' room (they see every branch). Cashier sockets join a
 * 'cashiers' room (for branch-agnostic broadcasts like branding changes)
 * plus a `branch:<id>` room, so stock/price updates only reach cashiers
 * working at that same branch.
 */
function initSockets(io) {
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      if (!token) return next(new Error('Authentication required'));

      const payload = jwt.verify(token, process.env.JWT_SECRET);
      const user = await User.findById(payload.id);
      if (!user || !user.active) return next(new Error('Account not found or disabled'));

      socket.user = user;
      next();
    } catch (err) {
      next(new Error('Invalid or expired session'));
    }
  });

  io.on('connection', (socket) => {
    if (socket.user.role === 'admin') {
      socket.join('admins');
    } else {
      socket.join('cashiers');
      if (socket.user.branch) socket.join(`branch:${socket.user.branch}`);
    }

    socket.on('disconnect', () => {
      // no-op: rooms are cleaned up automatically by Socket.IO
    });
  });
}

module.exports = initSockets;
