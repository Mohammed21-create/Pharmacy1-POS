/* global io, Auth */

/**
 * Connects to the server's Socket.IO namespace using the same JWT as the
 * REST API. The server places the socket into an 'admins' or 'cashiers'
 * room based on the token's role, so each screen only needs to listen for
 * the events relevant to it.
 */
function connectSocket() {
  const token = Auth.getToken();
  if (!token || typeof io === 'undefined') return null;

  const socket = io({ auth: { token } });

  socket.on('connect_error', (err) => {
    console.warn('Realtime connection issue:', err.message);
  });

  return socket;
}
