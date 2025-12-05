const express = require('express');
const multer = require('multer');
const sqlite3 = require('sqlite3').verbose();
const path = require('path');
const fs = require('fs');

const UPLOADS_DIR = path.join(__dirname, 'uploads');
if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

const app = express();
const PORT = 3000;

const db = new sqlite3.Database('./files.db', (err) => {
  if (err) {
    console.error('Ошибка подключения к БД:', err.message);
  } else {
    console.log('Подключено к SQLite');
  }
});

db.serialize(() => {
  db.run(`CREATE TABLE IF NOT EXISTS uploaded_files (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    originalname TEXT NOT NULL,
    filename TEXT NOT NULL UNIQUE,
    path TEXT NOT NULL,
    size INTEGER,
    upload_time DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
});

const generateSafeFilename = (originalname) => {
  const ext = path.extname(originalname).toLowerCase();
  const name = path.basename(originalname, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${name}_${Date.now()}${ext}`;
};

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/');
  },
  filename: (req, file, cb) => {
    const safeName = generateSafeFilename(file.originalname);
    cb(null, safeName);
  }
});
const fileFilter = (req, file, cb) => {
  const allowedTypes = [
    'image/jpeg',
    'image/png',
    'application/pdf',
    'text/plain',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document' // .docx
  ];
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Недопустимый тип файла. Разрешены: JPG, PNG, PDF, TXT, DOCX'));
  }
};

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024,
    files: 1
  },
  fileFilter: fileFilter
});

app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(UPLOADS_DIR));


app.post('/upload', upload.single('filedata'), (req, res) => {
  if (!req.file) {
    return res.status(400).send('Файл не был загружен.');
  }

  const { originalname, filename, path: filePath, size } = req.file;

  const stmt = db.prepare(`
    INSERT INTO uploaded_files (originalname, filename, path, size)
    VALUES (?, ?, ?, ?)
  `);

  stmt.run(originalname, filename, filePath, size, function (err) {
    if (err) {
      console.error('DB error:', err);
      return res.status(500).send('Ошибка при сохранении в базу данных.');
    }
    res.send(`
      <div style="
        background: #fff7fa;
        padding: 20px;
        border-radius: 16px;
        text-align: center;
        max-width: 500px;
        margin: 40px auto;
        font-family: sans-serif;
        color: #e85e8e;
      ">
        <h2>Успешно!</h2>
        <p>Файл "${originalname}" загружен.</p>
        <a href="/files.html" style="color: #e85e8e; text-decoration: underline;">Посмотреть все файлы</a>
      </div>
    `);
  });
  stmt.finalize();
});


app.get('/api/files', (req, res) => {
  db.all('SELECT id, originalname, filename, size FROM uploaded_files ORDER BY upload_time DESC', [], (err, rows) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json(rows);
  });
});

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).send('Ошибка: файл слишком большой (макс. 5 МБ).');
    }
    return res.status(400).send('Ошибка загрузки: ' + err.message);
  }
  if (err.message && err.message.includes('Недопустимый тип файла')) {
    return res.status(400).send(err.message);
  }
  next(err);
});

app.listen(PORT, () => {
  console.log(`Сервер запущен: http://localhost:${PORT}`);
});