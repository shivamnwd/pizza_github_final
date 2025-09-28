const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const sqlite3 = require('sqlite3').verbose();
const { v4: uuidv4 } = require('uuid');
const path = require('path');
const moment = require('moment');
// Robust parser for SQLite UTC timestamps with optional fractional seconds or ISO strings
function parseSQLiteUtc(dateStr) {
  if (!dateStr) return null;
  const candidates = [
    'YYYY-MM-DD HH:mm:ss',
    'YYYY-MM-DD HH:mm:ss.SSS',
    moment.ISO_8601
  ];
  for (const fmt of candidates) {
    const m = fmt === moment.ISO_8601
      ? moment.utc(dateStr, moment.ISO_8601, true)
      : moment.utc(dateStr, fmt, true);
    if (m.isValid()) return m;
  }
  // Fallback: best effort treat as UTC
  return moment.utc(dateStr);
}
// Helper: parse SQLite UTC timestamp and format in server local time
function formatOrderDateLocal(dateStr) {
  const m = parseSQLiteUtc(dateStr);
  if (!m) return '';
  return m.local().format('DD-MM-YYYY HH:mm:ss');
}
// Helper: format SQLite UTC timestamp specifically in IST (Asia/Kolkata, UTC+5:30)
function formatOrderDateIST(dateStr) {
  const m = parseSQLiteUtc(dateStr);
  if (!m) return '';
  return m.utcOffset(330).format('DD-MM-YYYY hh:mm:ss A [IST]');
}
const https = require('https');
const querystring = require('querystring');

const app = express();
const PORT = process.env.PORT || 3000;

// Twilio REST (SDK-free) SMS config
const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID || '';
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN || '';
const TWILIO_PHONE_NUMBER = process.env.TWILIO_PHONE_NUMBER || '';

function sendOrderSMS(phoneNumber, orderId, customerName, items, totalAmount, status) {
  return new Promise((resolve) => {
    const itemsText = items.map(item => `${item.name} x${item.qty || 1}`).join(', ');
    const message = `🍕 Smoky Slice Pizza\n\nOrder ID: ${orderId}\nCustomer: ${customerName}\nItems: ${itemsText}\nTotal: ₹${totalAmount}\nStatus: ${status.toUpperCase()}\n\nThank you for choosing Smoky Slice!`;

    if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_PHONE_NUMBER) {
      console.log('⚠️ SMS skipped: Twilio env vars missing');
      return resolve(false);
    }

    const postData = querystring.stringify({
      To: phoneNumber,
      From: TWILIO_PHONE_NUMBER,
      Body: message
    });

    const authHeader = Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString('base64');
    const options = {
      hostname: 'api.twilio.com',
      path: `/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`,
      method: 'POST',
      headers: {
        'Authorization': `Basic ${authHeader}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': Buffer.byteLength(postData)
      }
    };

    const req = https.request(options, (res) => {
      const chunks = [];
      res.on('data', (d) => chunks.push(d));
      res.on('end', () => {
        const statusOk = res.statusCode && res.statusCode >= 200 && res.statusCode < 300;
        if (statusOk) {
          console.log(`✅ SMS sent to ${phoneNumber} for order ${orderId}`);
          resolve(true);
        } else {
          console.error('❌ SMS Error:', Buffer.concat(chunks).toString());
          resolve(false);
        }
      });
    });

    req.on('error', (e) => {
      console.error('❌ SMS Request Error:', e.message);
      resolve(false);
    });

    req.write(postData);
    req.end();
  });
}

// Twilio/SMS removed for a lean setup

// Analytics Functions
function updateDailyAnalytics(orderDate, totalAmount, status) {
  const date = moment(orderDate).format('YYYY-MM-DD');
  
  db.get('SELECT * FROM daily_analytics WHERE date = ?', [date], (err, row) => {
    if (err) {
      console.error('Error checking daily analytics:', err);
      return;
    }
    
    if (row) {
      // Update existing record
      const newTotalOrders = row.total_orders + 1;
      const newTotalRevenue = row.total_revenue + totalAmount;
      const newPendingOrders = status === 'pending' ? row.pending_orders + 1 : row.pending_orders;
      const newCompletedOrders = status === 'delivered' ? row.completed_orders + 1 : row.completed_orders;
      
      db.run(`UPDATE daily_analytics SET 
        total_orders = ?, 
        total_revenue = ?, 
        pending_orders = ?, 
        completed_orders = ?
        WHERE date = ?`, 
        [newTotalOrders, newTotalRevenue, newPendingOrders, newCompletedOrders, date]);
    } else {
      // Create new record
      const pendingOrders = status === 'pending' ? 1 : 0;
      const completedOrders = status === 'delivered' ? 1 : 0;
      
      db.run(`INSERT INTO daily_analytics (date, total_orders, total_revenue, pending_orders, completed_orders) 
        VALUES (?, 1, ?, ?, ?)`, 
        [date, totalAmount, pendingOrders, completedOrders]);
    }
  });
}

function updateMonthlyAnalytics(orderDate, totalAmount, customerName, items) {
  const month = moment(orderDate).format('YYYY-MM');
  
  db.get('SELECT * FROM monthly_analytics WHERE month = ?', [month], (err, row) => {
    if (err) {
      console.error('Error checking monthly analytics:', err);
      return;
    }
    
    if (row) {
      // Update existing record
      const newTotalOrders = row.total_orders + 1;
      const newTotalRevenue = row.total_revenue + totalAmount;
      const newAvgOrderValue = newTotalRevenue / newTotalOrders;
      
      db.run(`UPDATE monthly_analytics SET 
        total_orders = ?, 
        total_revenue = ?, 
        avg_order_value = ?
        WHERE month = ?`, 
        [newTotalOrders, newTotalRevenue, newAvgOrderValue, month]);
    } else {
      // Create new record
      db.run(`INSERT INTO monthly_analytics (month, year, total_orders, total_revenue, avg_order_value) 
        VALUES (?, ?, 1, ?, ?)`, 
        [month, moment(orderDate).format('YYYY'), totalAmount, totalAmount]);
    }
  });
}

// Excel export removed for lean setup

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Serve static files from root directory
app.use(express.static('.'));

// Database setup
const db = new sqlite3.Database('pizza_orders.db');

// Create orders table
db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    customer_name TEXT NOT NULL,
    customer_phone TEXT NOT NULL,
    customer_address TEXT NOT NULL,
    items TEXT NOT NULL,
    total_amount INTEGER NOT NULL,
    status TEXT DEFAULT 'pending',
    order_date DATETIME DEFAULT CURRENT_TIMESTAMP,
    order_day TEXT,
    order_month TEXT,
    order_year TEXT,
    sms_sent BOOLEAN DEFAULT 0
  )`);
  
  // Add missing columns if they don't exist
  db.run(`ALTER TABLE orders ADD COLUMN order_day TEXT`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.log('order_day column already exists or error:', err.message);
    }
  });
  
  db.run(`ALTER TABLE orders ADD COLUMN order_month TEXT`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.log('order_month column already exists or error:', err.message);
    }
  });
  
  db.run(`ALTER TABLE orders ADD COLUMN order_year TEXT`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.log('order_year column already exists or error:', err.message);
    }
  });
  
  db.run(`ALTER TABLE orders ADD COLUMN sms_sent BOOLEAN DEFAULT 0`, (err) => {
    if (err && !err.message.includes('duplicate column name')) {
      console.log('sms_sent column already exists or error:', err.message);
    }
  });
  
  // Create analytics table for daily/monthly reports
  db.run(`CREATE TABLE IF NOT EXISTS daily_analytics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    date TEXT NOT NULL,
    total_orders INTEGER DEFAULT 0,
    total_revenue INTEGER DEFAULT 0,
    pending_orders INTEGER DEFAULT 0,
    completed_orders INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  
  db.run(`CREATE TABLE IF NOT EXISTS monthly_analytics (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    month TEXT NOT NULL,
    year TEXT NOT NULL,
    total_orders INTEGER DEFAULT 0,
    total_revenue INTEGER DEFAULT 0,
    avg_order_value REAL DEFAULT 0,
    top_customer TEXT,
    top_pizza TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
});

// Routes

// Get all orders (for admin panel)
app.get('/api/orders', (req, res) => {
  db.all('SELECT * FROM orders ORDER BY order_date DESC', (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

// Get single order
app.get('/api/orders/:id', (req, res) => {
  const { id } = req.params;
  db.get('SELECT * FROM orders WHERE id = ?', [id], (err, row) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    if (!row) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    res.json(row);
  });
});

// Create new order
app.post('/api/orders', async (req, res) => {
  const { customer_name, customer_phone, customer_address, items, total_amount } = req.body;
  
  if (!customer_name || !customer_phone || !customer_address || !items || !total_amount) {
    res.status(400).json({ error: 'All fields are required' });
    return;
  }

  const orderId = uuidv4();
  const itemsJson = JSON.stringify(items);
  const orderDate = new Date();
  const orderDay = moment(orderDate).format('YYYY-MM-DD');
  const orderMonth = moment(orderDate).format('YYYY-MM');
  const orderYear = moment(orderDate).format('YYYY');

  db.run(
    'INSERT INTO orders (id, customer_name, customer_phone, customer_address, items, total_amount, order_day, order_month, order_year) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [orderId, customer_name, customer_phone, customer_address, itemsJson, total_amount, orderDay, orderMonth, orderYear],
    async function(err) {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }
      
      // Update analytics
      updateDailyAnalytics(orderDate, total_amount, 'pending');
      updateMonthlyAnalytics(orderDate, total_amount, customer_name, items);
      
      // Try sending SMS (no SDK)
      try {
        const sent = await sendOrderSMS(customer_phone, orderId, customer_name, items, total_amount, 'pending');
        if (sent) {
          db.run('UPDATE orders SET sms_sent = 1 WHERE id = ?', [orderId]);
        }
      } catch (e) {
        console.error('SMS send failed:', e.message);
      }
      
      res.json({ 
        success: true, 
        orderId: orderId,
        message: 'Order placed successfully!'
      });
    }
  );
});

// Update order status
app.put('/api/orders/:id/status', async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!status || !['pending', 'confirmed', 'preparing', 'ready', 'delivered', 'cancelled'].includes(status)) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }

  // First get order details for SMS
  db.get('SELECT * FROM orders WHERE id = ?', [id], async (err, order) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    if (!order) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }

    // Update order status
    db.run('UPDATE orders SET status = ? WHERE id = ?', [status, id], async function(err) {
      if (err) {
        res.status(500).json({ error: err.message });
        return;
      }
      if (this.changes === 0) {
        res.status(404).json({ error: 'Order not found' });
        return;
      }

      // Send SMS notification for status update
      try {
        const items = JSON.parse(order.items);
        await sendOrderSMS(order.customer_phone, order.id, order.customer_name, items, order.total_amount, status);
      } catch (smsError) {
        console.error('SMS sending failed:', smsError);
      }

      res.json({ success: true, message: 'Order status updated' });
    });
  });
});

// Delete order
app.delete('/api/orders/:id', (req, res) => {
  const { id } = req.params;
  
  db.run('DELETE FROM orders WHERE id = ?', [id], function(err) {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    if (this.changes === 0) {
      res.status(404).json({ error: 'Order not found' });
      return;
    }
    res.json({ success: true, message: 'Order deleted successfully' });
  });
});

// Serve admin panel
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

// Analytics API endpoints
app.get('/api/analytics/daily', (req, res) => {
  const { date } = req.query;
  const query = date ? 
    'SELECT * FROM daily_analytics WHERE date = ? ORDER BY date DESC' :
    'SELECT * FROM daily_analytics ORDER BY date DESC LIMIT 30';
  const params = date ? [date] : [];
  
  db.all(query, params, (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

app.get('/api/analytics/monthly', (req, res) => {
  const { month } = req.query;
  const query = month ? 
    'SELECT * FROM monthly_analytics WHERE month = ? ORDER BY month DESC' :
    'SELECT * FROM monthly_analytics ORDER BY month DESC LIMIT 12';
  const params = month ? [month] : [];
  
  db.all(query, params, (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

app.get('/api/analytics/customers', (req, res) => {
  const query = `
    SELECT 
      customer_name,
      customer_phone,
      COUNT(*) as total_orders,
      SUM(total_amount) as total_spent,
      AVG(total_amount) as avg_order_value,
      MAX(order_date) as last_order_date
    FROM orders 
    GROUP BY customer_name, customer_phone 
    ORDER BY total_spent DESC 
    LIMIT 20
  `;
  
  db.all(query, [], (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

app.get('/api/analytics/pizzas', (req, res) => {
  const query = `
    SELECT 
      json_extract(items.value, '$.name') as pizza_name,
      SUM(json_extract(items.value, '$.qty')) as total_quantity,
      COUNT(*) as times_ordered,
      SUM(json_extract(items.value, '$.price') * json_extract(items.value, '$.qty')) as total_revenue
    FROM orders, json_each(items) as items
    GROUP BY json_extract(items.value, '$.name')
    ORDER BY total_quantity DESC
  `;
  
  db.all(query, [], (err, rows) => {
    if (err) {
      res.status(500).json({ error: err.message });
      return;
    }
    res.json(rows);
  });
});

// CSV Export Endpoints (Excel-friendly)
app.get('/api/export/daily/:date.csv', async (req, res) => {
  const { date } = req.params; // YYYY-MM-DD
  const query = `
    SELECT 
      o.id as order_id,
      o.customer_name,
      o.customer_phone,
      o.customer_address,
      o.total_amount,
      o.status,
      o.order_date,
      json_extract(items.value, '$.name') as pizza_name,
      json_extract(items.value, '$.qty') as quantity,
      json_extract(items.value, '$.price') as price
    FROM orders o, json_each(o.items) as items
    WHERE o.order_day = ?
    ORDER BY o.order_date DESC
  `;
  db.all(query, [date], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to export daily CSV' });
    }
    const header = ['Order ID','Customer Name','Phone','Address','Pizza Name','Quantity','Price','Total Amount','Status','Order Date'];
    const csvRows = [header.join(',')].concat(rows.map(r => [
      r.order_id,
      r.customer_name,
      r.customer_phone,
      r.customer_address.replace(/,/g,' '),
      r.pizza_name,
      r.quantity,
      r.price,
      r.total_amount,
      r.status,
      `'${formatOrderDateIST(r.order_date)}'`
    ].join(',')));
    const csv = csvRows.join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="daily_orders_${date}.csv"`);
    res.send(csv);
  });
});

app.get('/api/export/monthly/:month.csv', async (req, res) => {
  const { month } = req.params; // YYYY-MM
  const query = `
    SELECT 
      o.id as order_id,
      o.customer_name,
      o.customer_phone,
      o.customer_address,
      o.total_amount,
      o.status,
      o.order_date,
      o.order_day,
      json_extract(items.value, '$.name') as pizza_name,
      json_extract(items.value, '$.qty') as quantity,
      json_extract(items.value, '$.price') as price
    FROM orders o, json_each(o.items) as items
    WHERE o.order_month = ?
    ORDER BY o.order_date DESC
  `;
  db.all(query, [month], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to export monthly CSV' });
    }
    const header = ['Order ID','Customer Name','Phone','Address','Pizza Name','Quantity','Price','Total Amount','Status','Order Date','Order Day'];
    const csvRows = [header.join(',')].concat(rows.map(r => [
      r.order_id,
      r.customer_name,
      r.customer_phone,
      r.customer_address.replace(/,/g,' '),
      r.pizza_name,
      r.quantity,
      r.price,
      r.total_amount,
      r.status,
      `'${formatOrderDateIST(r.order_date)}'`,
      r.order_day
    ].join(',')));
    const csv = csvRows.join('\n');
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="monthly_orders_${month}.csv"`);
    res.send(csv);
  });
});

// Word Export (HTML-based .doc)
app.get('/api/export/word/daily/:date', (req, res) => {
  const { date } = req.params;
  const query = `
    SELECT 
      o.id as order_id,
      o.customer_name,
      o.customer_phone,
      o.customer_address,
      o.total_amount,
      o.status,
      o.order_date,
      json_extract(items.value, '$.name') as pizza_name,
      json_extract(items.value, '$.qty') as quantity,
      json_extract(items.value, '$.price') as price
    FROM orders o, json_each(o.items) as items
    WHERE o.order_day = ?
    ORDER BY o.order_date DESC
  `;
  db.all(query, [date], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to export daily Word' });
    }
    const rowsHtml = rows.map(r => `
      <tr>
        <td>${r.order_id}</td>
        <td>${r.customer_name}</td>
        <td>${r.customer_phone}</td>
        <td>${r.customer_address}</td>
        <td>${r.pizza_name}</td>
        <td>${r.quantity}</td>
        <td>${r.price}</td>
        <td>${r.total_amount}</td>
        <td>${r.status}</td>
        <td>${formatOrderDateIST(r.order_date)}</td>
      </tr>
    `).join('');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Daily Orders ${date}</title></head><body>
      <h2>Daily Orders - ${date}</h2>
      <table border="1" cellpadding="5" cellspacing="0">
        <tr><th>Order ID</th><th>Customer Name</th><th>Phone</th><th>Address</th><th>Pizza</th><th>Qty</th><th>Price</th><th>Total</th><th>Status</th><th>Order Date</th></tr>
        ${rowsHtml}
      </table>
    </body></html>`;
    res.setHeader('Content-Type', 'application/msword');
    res.setHeader('Content-Disposition', `attachment; filename="daily_orders_${date}.doc"`);
    res.send(html);
  });
});

app.get('/api/export/word/monthly/:month', (req, res) => {
  const { month } = req.params;
  const query = `
    SELECT 
      o.id as order_id,
      o.customer_name,
      o.customer_phone,
      o.customer_address,
      o.total_amount,
      o.status,
      o.order_date,
      o.order_day,
      json_extract(items.value, '$.name') as pizza_name,
      json_extract(items.value, '$.qty') as quantity,
      json_extract(items.value, '$.price') as price
    FROM orders o, json_each(o.items) as items
    WHERE o.order_month = ?
    ORDER BY o.order_date DESC
  `;
  db.all(query, [month], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to export monthly Word' });
    }
    const rowsHtml = rows.map(r => `
      <tr>
        <td>${r.order_id}</td>
        <td>${r.customer_name}</td>
        <td>${r.customer_phone}</td>
        <td>${r.customer_address}</td>
        <td>${r.pizza_name}</td>
        <td>${r.quantity}</td>
        <td>${r.price}</td>
        <td>${r.total_amount}</td>
        <td>${r.status}</td>
        <td>${formatOrderDateIST(r.order_date)}</td>
      </tr>
    `).join('');
    const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Monthly Orders ${month}</title></head><body>
      <h2>Monthly Orders - ${month}</h2>
      <table border="1" cellpadding="5" cellspacing="0">
        <tr><th>Order ID</th><th>Customer Name</th><th>Phone</th><th>Address</th><th>Pizza</th><th>Qty</th><th>Price</th><th>Total</th><th>Status</th><th>Order Date</th></tr>
        ${rowsHtml}
      </table>
    </body></html>`;
    res.setHeader('Content-Type', 'application/msword');
    res.setHeader('Content-Disposition', `attachment; filename="monthly_orders_${month}.doc"`);
    res.send(html);
  });
});

// Excel export endpoints removed

// Serve main pizza page
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'pizza1.html'));
});

// Start server
app.listen(PORT, () => {
  console.log(`🍕 Pizza Backend Server running on http://localhost:${PORT}`);
  console.log(`📊 Admin Panel: http://localhost:${PORT}/admin`);
  console.log(`🏠 Main Site: http://localhost:${PORT}`);
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('\n🛑 Shutting down server...');
  db.close((err) => {
    if (err) {
      console.error('Error closing database:', err.message);
    } else {
      console.log('✅ Database connection closed.');
    }
    process.exit(0);
  });
});
