const http = require('http');
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { program } = require('commander');

// ─── CLI Arguments ────────────────────────────────────────────────────────────
program
  .requiredOption('-h, --host <host>', 'Server host address')
  .requiredOption('-p, --port <port>', 'Server port', parseInt)
  .requiredOption('-c, --cache <path>', 'Path to cache directory for uploaded files');

program.parse(process.argv);
const options = program.opts();

const HOST = options.host;
const PORT = options.port;
const CACHE_DIR = path.resolve(options.cache);

// Create cache directory if it does not exist
if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  console.log(`Created cache directory: ${CACHE_DIR}`);
}

// ─── In-memory inventory store ────────────────────────────────────────────────
const inventory = {};

// ─── Express App ──────────────────────────────────────────────────────────────
const app = express();

// Parse URL-encoded bodies (for POST /search)
app.use(express.urlencoded({ extended: true }));
// Parse JSON bodies (for PUT /inventory/:id)
app.use(express.json());

// ─── Multer setup for file uploads ────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, CACHE_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `${uuidv4()}${ext}`);
  },
});
const upload = multer({ storage });

// ─── Helper: 405 for wrong method ─────────────────────────────────────────────
function methodNotAllowed(req, res) {
  res.status(405).send('Method Not Allowed');
}

// ─── Routes ───────────────────────────────────────────────────────────────────

// GET /RegisterForm.html
app.get('/RegisterForm.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'RegisterForm.html'));
});

// GET /SearchForm.html
app.get('/SearchForm.html', (req, res) => {
  res.sendFile(path.join(__dirname, 'SearchForm.html'));
});

// POST /register — register new inventory item
app.post('/register', upload.single('photo'), (req, res) => {
  const { inventory_name, description } = req.body;

  if (!inventory_name || inventory_name.trim() === '') {
    return res.status(400).json({ error: 'inventory_name is required' });
  }

  const id = uuidv4();
  const photoFile = req.file ? req.file.filename : null;

  inventory[id] = {
    id,
    inventory_name: inventory_name.trim(),
    description: description || '',
    photo: photoFile,
  };

  console.log(`Registered new item: ${id} — ${inventory_name}`);
  return res.status(201).json({ id, message: 'Item registered successfully' });
});

// GET /inventory — list all items
app.get('/inventory', (req, res) => {
  const items = Object.values(inventory).map((item) => ({
    id: item.id,
    inventory_name: item.inventory_name,
    description: item.description,
    photo_url: item.photo ? `/inventory/${item.id}/photo` : null,
  }));
  return res.status(200).json(items);
});

// GET /inventory/:id — get single item
app.get('/inventory/:id', (req, res) => {
  const item = inventory[req.params.id];
  if (!item) return res.status(404).json({ error: 'Item not found' });

  return res.status(200).json({
    id: item.id,
    inventory_name: item.inventory_name,
    description: item.description,
    photo_url: item.photo ? `/inventory/${item.id}/photo` : null,
  });
});

// PUT /inventory/:id — update name or description
app.put('/inventory/:id', (req, res) => {
  const item = inventory[req.params.id];
  if (!item) return res.status(404).json({ error: 'Item not found' });

  const { inventory_name, description } = req.body;
  if (inventory_name !== undefined) item.inventory_name = inventory_name;
  if (description !== undefined) item.description = description;

  return res.status(200).json({ message: 'Item updated', item });
});

// DELETE /inventory/:id — delete item
app.delete('/inventory/:id', (req, res) => {
  const item = inventory[req.params.id];
  if (!item) return res.status(404).json({ error: 'Item not found' });

  // Remove photo file if it exists
  if (item.photo) {
    const photoPath = path.join(CACHE_DIR, item.photo);
    if (fs.existsSync(photoPath)) fs.unlinkSync(photoPath);
  }

  delete inventory[req.params.id];
  return res.status(200).json({ message: 'Item deleted' });
});

// GET /inventory/:id/photo — get photo
app.get('/inventory/:id/photo', (req, res) => {
  const item = inventory[req.params.id];
  if (!item) return res.status(404).json({ error: 'Item not found' });
  if (!item.photo) return res.status(404).json({ error: 'Photo not found' });

  const photoPath = path.join(CACHE_DIR, item.photo);
  if (!fs.existsSync(photoPath)) return res.status(404).json({ error: 'Photo file not found' });

  res.setHeader('Content-Type', 'image/jpeg');
  return res.status(200).sendFile(photoPath);
});

// PUT /inventory/:id/photo — update photo
app.put('/inventory/:id/photo', upload.single('photo'), (req, res) => {
  const item = inventory[req.params.id];
  if (!item) return res.status(404).json({ error: 'Item not found' });

  if (!req.file) return res.status(400).json({ error: 'No photo provided' });

  // Remove old photo
  if (item.photo) {
    const oldPath = path.join(CACHE_DIR, item.photo);
    if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
  }

  item.photo = req.file.filename;
  return res.status(200).json({ message: 'Photo updated' });
});

// POST /search — search by ID (x-www-form-urlencoded)
app.post('/search', (req, res) => {
  const { id, includePhoto } = req.body;

  if (!id) return res.status(400).json({ error: 'id is required' });

  const item = inventory[id];
  if (!item) return res.status(404).json({ error: 'Item not found' });

  const result = {
    id: item.id,
    inventory_name: item.inventory_name,
    description: item.description,
  };

  if (includePhoto === 'on' || includePhoto === 'true' || includePhoto === '1') {
    result.photo_url = item.photo ? `/inventory/${item.id}/photo` : null;
  }

  return res.status(200).json(result);
});

// ─── 405 handlers for incorrect methods on known endpoints ───────────────────
app.all('/register', methodNotAllowed);
app.all('/inventory', methodNotAllowed);
app.all('/inventory/:id/photo', methodNotAllowed);
app.all('/inventory/:id', methodNotAllowed);
app.all('/search', methodNotAllowed);
app.all('/RegisterForm.html', methodNotAllowed);
app.all('/SearchForm.html', methodNotAllowed);

// ─── Start server ─────────────────────────────────────────────────────────────
const server = http.createServer(app);
server.listen(PORT, HOST, () => {
  console.log(`Inventory service running at http://${HOST}:${PORT}`);
  console.log(`Cache directory: ${CACHE_DIR}`);
});
