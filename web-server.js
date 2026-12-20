const express = require('express');
const path = require('path');
const pino = require('pino');

const app = express();
const logger = pino(require('pino-pretty')());

// Serve static files
app.use(express.static(__dirname));

// Serve improved dashboard
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard-improved.html'));
});

// Legacy dashboard for backward compatibility
app.get('/dashboard', (req, res) => {
  res.sendFile(path.join(__dirname, 'dashboard.html'));
});

const PORT = process.env.WEB_PORT || 8080;
app.listen(PORT, () => {
  logger.info(`Web server running on http://localhost:${PORT}`);
});
