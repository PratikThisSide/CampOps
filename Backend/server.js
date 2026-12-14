require('dotenv').config();
const express = require('express');
const path = require('path');
const cors = require('cors');

function createApp(db) {
  if (!db || typeof db.query !== 'function') {
    throw new TypeError('A database connection with a query method is required.');
  }

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '16kb' }));
  app.use(express.static(path.join(__dirname, '../Frontend')));

  app.post('/api/requests', (req, res) => {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      return res.status(400).json({ message: 'Request body must be a JSON object.' });
    }

    const { building, room_number, description } = req.body;
    const requestFields = [
      ['building', building, 100],
      ['room_number', room_number, 20],
      ['description', description, 2000],
    ];
    const invalidFields = requestFields
      .filter(([, value, maxLength]) => (
        typeof value !== 'string' || value.trim().length === 0 || value.trim().length > maxLength
      ))
      .map(([name]) => name);

    if (invalidFields.length > 0) {
      return res.status(400).json({
        message: 'Provide a non-empty value within the allowed length for each field.',
        fields: invalidFields,
      });
    }

    const normalizedBuilding = building.trim();
    const normalizedRoomNumber = room_number.trim();
    const normalizedDescription = description.trim();

    const email = 'alice@student.com'; // TODO: replace with the authenticated user's email.
    const getUserQuery = 'SELECT user_id FROM users WHERE email = ?';

    db.query(getUserQuery, [email], (lookupError, results) => {
      if (lookupError) {
        console.error('Error finding user:', lookupError);
        return res.status(500).json({ message: 'User lookup failed.' });
      }

      if (results.length === 0) {
        return res.status(404).json({ message: 'User not found.' });
      }

      const userId = results[0].user_id;
      const insertQuery = `
        INSERT INTO requests (user_id, building, room_number, description, status_id)
        VALUES (?, ?, ?, ?, ?)
      `;

      db.query(insertQuery, [userId, normalizedBuilding, normalizedRoomNumber, normalizedDescription, 1], (insertError, result) => {
        if (insertError) {
          console.error('Error inserting request:', insertError);
          return res.status(500).json({ message: 'Failed to submit request.' });
        }

        return res.status(201).json({
          message: 'Request submitted successfully.',
          requestId: result.insertId,
        });
      });
    });
  });

  // Express 5 no longer accepts the unnamed '*' route pattern.
  app.use((req, res, next) => {
    if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
    return res.sendFile(path.join(__dirname, '../Frontend', 'login.html'));
  });

  app.use((err, req, res, next) => {
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ message: 'Request body must contain valid JSON.' });
    }

    if (err.type === 'entity.too.large') {
      return res.status(413).json({ message: 'Request body is too large.' });
    }

    console.error(err.stack);
    res.status(500).send('Something broke!');
  });

  return app;
}

function startServer() {
  const mysql = require('mysql2');
  const PORT = process.env.PORT || 5000;
  const dbConfig = process.env.DATABASE_URL
    ? {
        uri: process.env.DATABASE_URL,
        ssl: { rejectUnauthorized: false },
      }
    : {
        host: process.env.DB_HOST,
        port: process.env.DB_PORT || 3306,
        user: process.env.DB_USER,
        password: process.env.DB_PASS || process.env.DB_PASSWORD,
        database: process.env.DB_NAME,
      };

  const db = mysql.createConnection(dbConfig);
  db.connect((err) => {
    if (err) {
      console.error('Database connection failed:', err);
      process.exitCode = 1;
      return;
    }

    console.log('Connected to MySQL database.');
    createApp(db).listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  });
}

if (require.main === module) startServer();

module.exports = { createApp };
