/* eslint-disable no-unused-vars */

// Catches errors thrown/passed in any route and returns a consistent JSON shape.
// Placed last in server.js so it only sees errors that reached the end of the chain.
function errorHandler(err, req, res, next) {
  console.error(err);

  if (err.name === 'ValidationError') {
    return res.status(400).json({ message: err.message });
  }
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'field';
    return res.status(409).json({ message: `That ${field} is already in use` });
  }

  res.status(err.status || 500).json({ message: err.message || 'Something went wrong' });
}

module.exports = errorHandler;
