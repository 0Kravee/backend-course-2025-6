const http = require('http');
const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const { program } = require('commander');

// Swagger imports
const swaggerUi = require('swagger-ui-express');
const swaggerJsdoc = require('swagger-jsdoc');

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

if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
  console.log(`Created cache directory: ${CACHE_DIR}`);
}

const inventory = {};
const app = express();

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// ─── Swagger Configuration (Centralized) ──────────────────────────────────────
const swaggerOptions = {
  definition: {
    openapi: '3.0.0',
    info: {
      title: 'Inventory API',
      version: '1.0.0',
      description: 'API для керування інвентарем — LNU Faculty of Electronics',
    },
    servers: [{ url: `http://${HOST}:${PORT}` }],
    paths: {
      '/inventory': {
        get: {
          summary: 'Отримати список усіх предметів',
          responses: { 200: { description: 'Успішно' } }
        }
      },
      '/register': {
        post: {
          summary: 'Реєстрація нового предмета',
          requestBody: {
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  properties: {
                    inventory_name: { type: 'string' },
                    description: { type: 'string' },
                    photo: { type: 'string', format: 'binary' }
                  },
                  required: ['inventory_name']
                }
              }
            }
          },
          responses: { 201: { description: 'Створено' } }
        }
      },
      '/inventory/{id}': {
        get: {
          summary: 'Отримати предмет за ID',
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'OK' }, 404: { description: 'Не знайдено' } }
        },
        put: {
          summary: 'Оновити дані предмета',
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          requestBody: {
            content: { 'application/json': { schema: { type: 'object', properties: { inventory_name: { type: 'string' }, description: { type: 'string' } } } } }
          },
          responses: { 200: { description: 'Оновлено' } }
        },
        delete: {
          summary: 'Видалити предмет',
          parameters: [{ in: 'path', name: 'id', required: true, schema: { type: 'string' } }],
          responses: { 200: { description: 'Видалено' } }
        }
      },
      '/search': {
        post: {
          summary: 'Пошук предмета за ID',
          requestBody: {
            content: {
              'application/x-www-form-urlencoded': {
                schema: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    includePhoto: { type: 'string', enum: ['true', 'false'] }
                  },
                  required: ['id']
                }
              }
            }
          },
          responses: { 200: { description: 'Результат пошуку' } }
        }
      }
    }
  },
  apis: [], // Ми описали все в definition.paths, тому apis пустий
};

const swaggerSpec = swaggerJsdoc(swaggerOptions);
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

// ─── Multer setup ────────────────────────────────────────────────────────────
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, CACHE_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname) || '.jpg';
    cb(null, `${uuidv4()}${ext}`);
  },
});
const upload = multer({ storage });

function methodNotAllowed(req, res) {
  res.status(405).send('Method Not Allowed');
}

// ─── Routes ───────────────────────────────────────────────────────────────────

app.get('/inventory', (req, res) => {
  const items = Object.values(inventory).map((item) => ({
    id: item.id,
    inventory_name: item.inventory_name,
    description: item.description,
    photo_url: item.photo ? `/inventory/${item.id}/photo` : null,
  }));
  return res.status(200).json(items);
});

app.post('/register', upload.single('photo'), (req, res) => {
  const { inventory_name, description } = req.body;
  if (!inventory_name || inventory_name.trim() === '') {
    return res.status(400).json({ error: 'inventory_name is required' });
  }
  const id = uuidv4();
  const photoFile = req.file ? req.file.filename : null;
  inventory[id] = { id, inventory_name: inventory_name.trim(), description: description || '', photo: photoFile };
  return res.status(201).json({ id, message: 'Item registered successfully' });
});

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

app.put('/inventory/:id', (req, res) => {
  const item = inventory[req.params.id];
  if (!item) return res.status(404).json({ error: 'Item not found' });
  const { inventory_name, description } = req.body;
  if (inventory_name !== undefined) item.inventory_name = inventory_name;
  if (description !== undefined) item.description = description;
  return res.status(200).json({ message: 'Item updated', item });
});

app.delete('/inventory/:id', (req, res) => {
  const item = inventory[req.params.id];
  if (!item) return res.status(404).json({ error: 'Item not found' });
  if (item.photo) {
    const photoPath = path.join(CACHE_DIR, item.photo);
    if (fs.existsSync(photoPath)) fs.unlinkSync(photoPath);
  }
  delete inventory[req.params.id];
  return res.status(200).json({ message: 'Item deleted' });
});

app.get('/inventory/:id/photo', (req, res) => {
  const item = inventory[req.params.id];
  if (!item || !item.photo) return res.status(404).json({ error: 'Photo not found' });
  const photoPath = path.join(CACHE_DIR, item.photo);
  res.setHeader('Content-Type', 'image/jpeg');
  return res.status(200).sendFile(photoPath);
});

app.post('/search', (req, res) => {
  const { id, includePhoto } = req.body;
  const item = inventory[id];
  if (!item) return res.status(404).json({ error: 'Item not found' });
  const result = { id: item.id, inventory_name: item.inventory_name, description: item.description };
  if (includePhoto === 'on' || includePhoto === 'true' || includePhoto === '1') {
    result.photo_url = item.photo ? `/inventory/${item.id}/photo` : null;
  }
  return res.status(200).json(result);
});

app.get('/RegisterForm.html', (req, res) => res.sendFile(path.join(__dirname, 'RegisterForm.html')));
app.get('/SearchForm.html', (req, res) => res.sendFile(path.join(__dirname, 'SearchForm.html')));

// 405 Обробники
app.all('/register', methodNotAllowed);
app.all('/inventory', methodNotAllowed);
app.all('/inventory/:id/photo', methodNotAllowed);
app.all('/inventory/:id', methodNotAllowed);
app.all('/search', methodNotAllowed);

const server = http.createServer(app);
server.listen(PORT, HOST, () => {
  console.log(`Inventory service running at http://${HOST}:${PORT}`);
  console.log(`Swagger documentation: http://${HOST}:${PORT}/api-docs`);
});
