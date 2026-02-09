require("dotenv").config();

const express = require("express");
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const path = require("path");
const cors = require("cors");
const nodemailer = require("nodemailer");
const WebSocket = require("ws");
const fs = require("fs");
const http = require("http");
const { Parser } = require("json2csv");
const PDFDocument = require("pdfkit");

const app = express();
const port = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "change-me";
const mongoUri = process.env.MONGODB_URI || "mongodb://localhost:27017/haccp_db";

mongoose
  .connect(mongoUri)
  .then(() => console.log("✅ MongoDB подключена"))
  .catch((err) => console.error("❌ Ошибка подключения к MongoDB:", err));

app.use(cors());
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true }));

const uploadsDir = path.join(__dirname, "uploads");
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

app.use("/uploads", express.static(uploadsDir));
app.use("/pdf", express.static(path.join(__dirname, "pdf")));

const frontendDir = path.join(__dirname, "frontend");
app.use(express.static(frontendDir));
app.get("/", (req, res) => {
  res.sendFile(path.join(frontendDir, "login.html"));
});

// ==================== МОДЕЛИ ДАННЫХ ====================
const UserSchema = new mongoose.Schema(
  {
    username: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    role: { type: String, enum: ["admin", "manager", "employee"], default: "employee" },
    organization: { type: String, default: "" }
  },
  { timestamps: true }
);

const User = mongoose.model("User", UserSchema);

const DocumentSchema = new mongoose.Schema(
  {
    title: { type: String, required: true },
    type: {
      type: String,
      enum: ["Журналы контроля", "Планы HACCP", "Отчеты аудита", "Другое"],
      required: true
    },
    content: { type: String, default: "" },
    status: {
      type: String,
      enum: ["Готов", "Активен", "Одобрен", "Требует проверки", "Черновик"],
      default: "Черновик"
    },
    fileUrl: { type: String, default: "" },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    organization: { type: String, required: true },
    version: { type: Number, default: 1 },
    tags: [{ type: String }],
    criticalPoints: [{ type: String }]
  },
  { timestamps: true }
);

const Document = mongoose.model("Document", DocumentSchema);

const HistorySchema = new mongoose.Schema(
  {
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: "Document", required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    action: {
      type: String,
      enum: ["create", "update", "delete", "status_change", "comment"],
      required: true
    },
    changes: { type: Object }
  },
  { timestamps: { createdAt: "timestamp", updatedAt: false } }
);

const History = mongoose.model("History", HistorySchema);

const CommentSchema = new mongoose.Schema(
  {
    documentId: { type: mongoose.Schema.Types.ObjectId, ref: "Document", required: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    content: { type: String, required: true },
    parentId: { type: mongoose.Schema.Types.ObjectId, ref: "Comment" }
  },
  { timestamps: true }
);

const Comment = mongoose.model("Comment", CommentSchema);

const NotificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    type: {
      type: String,
      enum: ["document_assigned", "document_updated", "comment", "status_change"],
      required: true
    },
    message: { type: String, required: true },
    read: { type: Boolean, default: false },
    link: { type: String, default: "" }
  },
  { timestamps: true }
);

const Notification = mongoose.model("Notification", NotificationSchema);

// ==================== НАСТРОЙКА ЗАГРУЗКИ ФАЙЛОВ ====================
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, uploadsDir);
  },
  filename: (req, file, cb) => {
    const uniqueSuffix = Date.now() + "-" + Math.round(Math.random() * 1000000);
    cb(null, uniqueSuffix + "-" + file.originalname);
  }
});

const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowedTypes = /pdf|doc|docx|xls|xlsx|jpg|jpeg|png/;
    const extname = allowedTypes.test(path.extname(file.originalname).toLowerCase());
    const mimetype = allowedTypes.test(file.mimetype);
    if (mimetype && extname) {
      return cb(null, true);
    }
    cb(new Error("Разрешены только файлы: PDF, DOC, DOCX, XLS, XLSX, JPG, PNG"));
  }
});

// ==================== УТИЛИТЫ ====================
const generateToken = (userId, role) =>
  jwt.sign({ userId, role }, JWT_SECRET, { expiresIn: "7d" });

const parseList = (value) => {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.filter(Boolean);
  } catch (err) {
    return String(value)
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  }
  return [];
};

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const getTransporter = () => {
  if (!process.env.SMTP_HOST || !process.env.SMTP_USER) {
    return nodemailer.createTransport({ jsonTransport: true });
  }

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: Number(process.env.SMTP_PORT || 587) === 465,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS
    }
  });
};

// ==================== АВТОРИЗАЦИЯ ====================
const authenticateToken = async (req, res, next) => {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) {
    return res.status(401).json({ error: "Токен отсутствует" });
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(payload.userId);
    if (!user) {
      return res.status(401).json({ error: "Пользователь не найден" });
    }
    req.user = {
      userId: user._id,
      role: user.role,
      organization: user.organization,
      username: user.username,
      email: user.email
    };
    next();
  } catch (error) {
    return res.status(403).json({ error: "Неверный токен" });
  }
};

const checkRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ error: "Недостаточно прав" });
  }
  next();
};

// ==================== WEBSOCKET ====================
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

wss.on("connection", (ws) => {
  ws.on("message", (message) => {
    try {
      const data = JSON.parse(message.toString());
      if (data.type === "subscribe") {
        ws.userId = String(data.userId || "");
      }
    } catch (error) {
      console.error("Ошибка WebSocket сообщения:", error);
    }
  });
});

const sendWebSocketNotification = (userId, notification) => {
  const target = String(userId);
  wss.clients.forEach((client) => {
    if (client.readyState === WebSocket.OPEN && client.userId === target) {
      client.send(
        JSON.stringify({
          type: "notification",
          data: notification
        })
      );
    }
  });
};

const createNotification = async ({ userId, type, message, link }) => {
  const notification = await new Notification({
    userId,
    type,
    message,
    link: link || ""
  }).save();

  sendWebSocketNotification(userId, notification);
  return notification;
};

// ==================== РОУТЫ АВТОРИЗАЦИИ ====================
app.post("/api/auth/register", async (req, res) => {
  try {
    const { username, email, password, organization, role } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({ error: "Заполните все обязательные поля" });
    }

    const existingUser = await User.findOne({ $or: [{ username }, { email }] });
    if (existingUser) {
      return res
        .status(400)
        .json({ error: "Пользователь с таким именем или email уже существует" });
    }

    const hashedPassword = await bcrypt.hash(password, 10);

    const user = new User({
      username,
      email,
      password: hashedPassword,
      role: role || "employee",
      organization: organization || ""
    });

    await user.save();

    const token = generateToken(user._id, user.role);

    res.json({
      success: true,
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        organization: user.organization
      }
    });
  } catch (error) {
    console.error("Ошибка регистрации:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password) {
      return res.status(400).json({ error: "Введите имя пользователя и пароль" });
    }

    const escaped = escapeRegex(username.trim());
    const user = await User.findOne({
      $or: [
        { username: new RegExp(`^${escaped}$`, "i") },
        { email: new RegExp(`^${escaped}$`, "i") }
      ]
    });
    if (!user) {
      return res.status(401).json({ error: "Неверное имя пользователя или пароль" });
    }

    const isValidPassword = await bcrypt.compare(password, user.password);
    if (!isValidPassword) {
      return res.status(401).json({ error: "Неверное имя пользователя или пароль" });
    }

    const token = generateToken(user._id, user.role);

    res.json({
      success: true,
      token,
      user: {
        id: user._id,
        username: user.username,
        email: user.email,
        role: user.role,
        organization: user.organization
      }
    });
  } catch (error) {
    console.error("Ошибка входа:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.get("/api/auth/me", authenticateToken, async (req, res) => {
  try {
    const user = await User.findById(req.user.userId).select("-password");
    res.json(user);
  } catch (error) {
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.put("/api/auth/password", authenticateToken, async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "Заполните все поля" });
    }

    const user = await User.findById(req.user.userId);
    if (!user) {
      return res.status(404).json({ error: "Пользователь не найден" });
    }

    const isValid = await bcrypt.compare(currentPassword, user.password);
    if (!isValid) {
      return res.status(401).json({ error: "Текущий пароль неверен" });
    }

    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();

    res.json({ success: true });
  } catch (error) {
    console.error("Ошибка смены пароля:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

// ==================== РОУТЫ ДОКУМЕНТОВ ====================
app.get("/api/documents", authenticateToken, async (req, res) => {
  try {
    const { type, status, search, page = 1, limit = 20 } = req.query;
    const query = { organization: req.user.organization };

    if (type) query.type = type;
    if (status) query.status = status;

    if (search) {
      query.$or = [
        { title: { $regex: search, $options: "i" } },
        { content: { $regex: search, $options: "i" } },
        { tags: { $regex: search, $options: "i" } }
      ];
    }

    const pageNum = Math.max(parseInt(page, 10) || 1, 1);
    const limitNum = Math.min(parseInt(limit, 10) || 20, 200);
    const skip = (pageNum - 1) * limitNum;

    const documents = await Document.find(query)
      .populate("createdBy", "username email")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum);

    const total = await Document.countDocuments(query);

    res.json({
      documents,
      pagination: {
        total,
        page: pageNum,
        limit: limitNum,
        pages: Math.ceil(total / limitNum)
      }
    });
  } catch (error) {
    console.error("Ошибка получения документов:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.get("/api/documents/:id", authenticateToken, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id).populate("createdBy", "username email");
    if (!document) {
      return res.status(404).json({ error: "Документ не найден" });
    }

    if (document.organization !== req.user.organization) {
      return res.status(403).json({ error: "Недостаточно прав" });
    }

    res.json(document);
  } catch (error) {
    console.error("Ошибка получения документа:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.post("/api/documents", authenticateToken, upload.single("file"), async (req, res) => {
  try {
    const { title, type, content, status, tags, criticalPoints } = req.body;

    if (!title || !type) {
      return res.status(400).json({ error: "Укажите название и тип" });
    }

    const document = new Document({
      title,
      type,
      content: content || "",
      status: status || "Черновик",
      fileUrl: req.file ? `/uploads/${req.file.filename}` : "",
      createdBy: req.user.userId,
      organization: req.user.organization,
      tags: parseList(tags),
      criticalPoints: parseList(criticalPoints)
    });

    await document.save();

    await new History({
      documentId: document._id,
      userId: req.user.userId,
      action: "create",
      changes: { title, type, status }
    }).save();

    if (req.user.role !== "admin") {
      const admin = await User.findOne({ organization: req.user.organization, role: "admin" });
      if (admin) {
        await createNotification({
          userId: admin._id,
          type: "document_assigned",
          message: `Новый документ "${title}" создан пользователем ${req.user.username}`,
          link: `/dashboard-extended.html#doc=${document._id}`
        });
      }
    }

    res.json({ success: true, document });
  } catch (error) {
    console.error("Ошибка создания документа:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.put("/api/documents/:id", authenticateToken, upload.single("file"), async (req, res) => {
  try {
    const { title, type, content, status, tags, criticalPoints } = req.body;
    const document = await Document.findById(req.params.id);

    if (!document) {
      return res.status(404).json({ error: "Документ не найден" });
    }

    if (document.organization !== req.user.organization) {
      return res.status(403).json({ error: "Недостаточно прав" });
    }

    const oldStatus = document.status;
    const oldTitle = document.title;

    document.title = title || document.title;
    document.type = type || document.type;
    document.content = content !== undefined ? content : document.content;
    document.status = status || document.status;
    document.tags = tags ? parseList(tags) : document.tags;
    document.criticalPoints = criticalPoints ? parseList(criticalPoints) : document.criticalPoints;

    if (req.file) {
      if (document.fileUrl) {
        const oldFilePath = path.join(__dirname, "uploads", path.basename(document.fileUrl));
        if (fs.existsSync(oldFilePath)) {
          fs.unlinkSync(oldFilePath);
        }
      }
      document.fileUrl = `/uploads/${req.file.filename}`;
    }

    document.version += 1;
    await document.save();

    const changes = {};
    if (title && title !== oldTitle) changes.title = { old: oldTitle, new: title };
    if (status && status !== oldStatus) changes.status = { old: oldStatus, new: status };

    await new History({
      documentId: document._id,
      userId: req.user.userId,
      action: "update",
      changes
    }).save();

    if (status && status !== oldStatus) {
      const admin = await User.findOne({ organization: req.user.organization, role: "admin" });
      if (admin) {
        await createNotification({
          userId: admin._id,
          type: "status_change",
          message: `Статус документа "${document.title}" изменен с "${oldStatus}" на "${status}"`,
          link: `/dashboard-extended.html#doc=${document._id}`
        });
      }
    }

    res.json({ success: true, document });
  } catch (error) {
    console.error("Ошибка обновления документа:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.delete("/api/documents/:id", authenticateToken, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);

    if (!document) {
      return res.status(404).json({ error: "Документ не найден" });
    }

    if (document.organization !== req.user.organization) {
      return res.status(403).json({ error: "Недостаточно прав" });
    }

    if (document.fileUrl) {
      const filePath = path.join(__dirname, "uploads", path.basename(document.fileUrl));
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    }

    await new History({
      documentId: document._id,
      userId: req.user.userId,
      action: "delete",
      changes: { title: document.title }
    }).save();

    await Document.findByIdAndDelete(req.params.id);

    res.json({ success: true });
  } catch (error) {
    console.error("Ошибка удаления документа:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.get("/api/documents/:id/download", authenticateToken, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);
    if (!document) {
      return res.status(404).json({ error: "Документ не найден" });
    }

    if (document.organization !== req.user.organization) {
      return res.status(403).json({ error: "Недостаточно прав" });
    }

    if (!document.fileUrl) {
      return res.status(404).json({ error: "Файл не найден" });
    }

    const filePath = path.join(__dirname, "uploads", path.basename(document.fileUrl));
    return res.download(filePath);
  } catch (error) {
    console.error("Ошибка скачивания файла:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

// Загрузка нескольких файлов
app.post("/api/uploads", authenticateToken, upload.array("files", 10), async (req, res) => {
  try {
    const files = (req.files || []).map((file) => ({
      filename: file.originalname,
      url: `/uploads/${file.filename}`,
      size: file.size
    }));

    res.json({ success: true, files });
  } catch (error) {
    console.error("Ошибка загрузки файлов:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

// ==================== КОММЕНТАРИИ ====================
app.get("/api/documents/:id/comments", authenticateToken, async (req, res) => {
  try {
    const comments = await Comment.find({ documentId: req.params.id })
      .populate("userId", "username email")
      .populate("parentId")
      .sort({ createdAt: 1 });

    res.json(comments);
  } catch (error) {
    console.error("Ошибка получения комментариев:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.post("/api/documents/:id/comments", authenticateToken, async (req, res) => {
  try {
    const { content, parentId } = req.body;

    const comment = new Comment({
      documentId: req.params.id,
      userId: req.user.userId,
      content,
      parentId: parentId || null
    });

    await comment.save();

    const document = await Document.findById(req.params.id);
    if (document && document.createdBy.toString() !== req.user.userId.toString()) {
      await createNotification({
        userId: document.createdBy,
        type: "comment",
        message: `Новый комментарий к документу "${document.title}"`,
        link: `/dashboard-extended.html#doc=${document._id}`
      });
    }

    const populatedComment = await Comment.findById(comment._id).populate("userId", "username email");
    res.json({ success: true, comment: populatedComment });
  } catch (error) {
    console.error("Ошибка создания комментария:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

// ==================== ИСТОРИЯ ====================
app.get("/api/documents/:id/history", authenticateToken, async (req, res) => {
  try {
    const history = await History.find({ documentId: req.params.id })
      .populate("userId", "username email")
      .sort({ timestamp: -1 });

    res.json(history);
  } catch (error) {
    console.error("Ошибка получения истории:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

// ==================== УВЕДОМЛЕНИЯ ====================
app.get("/api/notifications", authenticateToken, async (req, res) => {
  try {
    const { read, limit = 20 } = req.query;
    const query = { userId: req.user.userId };
    if (read !== undefined) query.read = read === "true";

    const notifications = await Notification.find(query)
      .sort({ createdAt: -1 })
      .limit(parseInt(limit, 10));

    const unreadCount = await Notification.countDocuments({ userId: req.user.userId, read: false });

    res.json({ notifications, unreadCount });
  } catch (error) {
    console.error("Ошибка получения уведомлений:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.put("/api/notifications/:id/read", authenticateToken, async (req, res) => {
  try {
    await Notification.findByIdAndUpdate(req.params.id, { read: true });
    res.json({ success: true });
  } catch (error) {
    console.error("Ошибка обновления уведомления:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.put("/api/notifications/read-all", authenticateToken, async (req, res) => {
  try {
    await Notification.updateMany({ userId: req.user.userId }, { read: true });
    res.json({ success: true });
  } catch (error) {
    console.error("Ошибка обновления уведомлений:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

// ==================== ЭКСПОРТ ====================
app.get("/api/documents/:id/export/pdf", authenticateToken, async (req, res) => {
  try {
    const document = await Document.findById(req.params.id);
    if (!document) {
      return res.status(404).json({ error: "Документ не найден" });
    }

    if (document.organization !== req.user.organization) {
      return res.status(403).json({ error: "Недостаточно прав" });
    }

    const doc = new PDFDocument();
    const filename = `${document.title.replace(/[^a-z0-9]/gi, "_")}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

    doc.pipe(res);
    doc.fontSize(24).text(document.title, { align: "center" });
    doc.moveDown();

    doc.fontSize(12).text(`Тип: ${document.type}`);
    doc.text(`Статус: ${document.status}`);
    doc.text(`Версия: ${document.version}`);
    doc.text(`Создан: ${document.createdAt.toLocaleDateString("ru-RU")}`);
    doc.text(`Обновлен: ${document.updatedAt.toLocaleDateString("ru-RU")}`);
    doc.moveDown();

    if (document.tags && document.tags.length > 0) {
      doc.text(`Теги: ${document.tags.join(", ")}`);
      doc.moveDown();
    }

    if (document.criticalPoints && document.criticalPoints.length > 0) {
      doc.text("Критические точки:");
      document.criticalPoints.forEach((point) => {
        doc.text(`• ${point}`);
      });
      doc.moveDown();
    }

    if (document.content) {
      doc.moveDown();
      doc.fontSize(14).text("Содержание:");
      doc.moveDown();
      doc.fontSize(11).text(document.content.replace(/<[^>]+>/g, ""));
    }

    doc.end();
  } catch (error) {
    console.error("Ошибка экспорта в PDF:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

app.get("/api/documents/export/excel", authenticateToken, async (req, res) => {
  try {
    const documents = await Document.find({ organization: req.user.organization });

    const data = documents.map((doc) => ({
      Название: doc.title,
      Тип: doc.type,
      Статус: doc.status,
      Версия: doc.version,
      Создан: doc.createdAt.toLocaleDateString("ru-RU"),
      Обновлен: doc.updatedAt.toLocaleDateString("ru-RU"),
      Теги: doc.tags.join(", ")
    }));

    const parser = new Parser();
    const csv = parser.parse(data);

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", "attachment; filename=documents.csv");
    res.send(csv);
  } catch (error) {
    console.error("Ошибка экспорта в Excel:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

// ==================== ОТПРАВКА ПОЧТЫ ====================
app.post("/api/documents/:id/send-email", authenticateToken, async (req, res) => {
  try {
    const { email, message } = req.body;
    const document = await Document.findById(req.params.id);

    if (!document) {
      return res.status(404).json({ error: "Документ не найден" });
    }

    if (document.organization !== req.user.organization) {
      return res.status(403).json({ error: "Недостаточно прав" });
    }

    const downloadLink = `${req.protocol}://${req.get("host")}/api/documents/${document._id}/download`;
    const transporter = getTransporter();

    await transporter.sendMail({
      from: process.env.SMTP_USER || "no-reply@haccp.local",
      to: email,
      subject: `HACCP Документ: ${document.title}`,
      html: `
        <h2>Документ системы HACCP</h2>
        <p>Здравствуйте!</p>
        <p>Вам отправлен документ системы безопасности пищевых продуктов HACCP.</p>
        <hr>
        <h3>${document.title}</h3>
        <p><strong>Тип:</strong> ${document.type}</p>
        <p><strong>Статус:</strong> ${document.status}</p>
        <p><strong>Версия:</strong> ${document.version}</p>
        ${message ? `<p><strong>Сообщение:</strong> ${message}</p>` : ""}
        <hr>
        <p><a href="${downloadLink}" style="background-color: #3b82f6; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px;">Скачать документ</a></p>
        <p><small>Это письмо отправлено автоматически. Пожалуйста, не отвечайте на него.</small></p>
      `
    });

    res.json({ success: true, message: "Письмо успешно отправлено" });
  } catch (error) {
    console.error("Ошибка отправки письма:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

// ==================== ДАШБОРД ====================
app.get("/api/dashboard/stats", authenticateToken, async (req, res) => {
  try {
    const totalDocs = await Document.countDocuments({ organization: req.user.organization });
    const compliantDocs = await Document.countDocuments({
      organization: req.user.organization,
      status: { $in: ["Готов", "Одобрен"] }
    });

    const docsWithCritical = await Document.find({
      organization: req.user.organization,
      criticalPoints: { $exists: true, $ne: [] }
    }).select("criticalPoints");

    const criticalPoints = docsWithCritical.reduce(
      (sum, doc) => sum + (doc.criticalPoints ? doc.criticalPoints.length : 0),
      0
    );

    const compliance = totalDocs === 0 ? 0 : Math.round((compliantDocs / totalDocs) * 100);

    res.json({
      totalDocs,
      compliance,
      criticalPoints,
      improvement: "+12%"
    });
  } catch (error) {
    console.error("Ошибка получения статистики:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

// ==================== ОТЧЕТЫ ====================
app.get("/api/reports/summary/pdf", authenticateToken, async (req, res) => {
  try {
    const totalDocs = await Document.countDocuments({ organization: req.user.organization });
    const statusCounts = await Document.aggregate([
      { $match: { organization: req.user.organization } },
      { $group: { _id: "$status", count: { $sum: 1 } } }
    ]);

    const doc = new PDFDocument();
    const filename = `haccp-summary-${Date.now()}.pdf`;

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

    doc.pipe(res);
    doc.fontSize(20).text("HACCP отчет (сводка)", { align: "center" });
    doc.moveDown();
    doc.fontSize(12).text(`Всего документов: ${totalDocs}`);
    doc.moveDown();
    doc.text("Статусы:");
    statusCounts.forEach((item) => {
      doc.text(`• ${item._id}: ${item.count}`);
    });
    doc.end();
  } catch (error) {
    console.error("Ошибка формирования отчета:", error);
    res.status(500).json({ error: "Ошибка сервера" });
  }
});

// ==================== ЗАПУСК ====================
server.listen(port, () => {
  console.log(`🚀 Сервер запущен на порту ${port}`);
});

process.on("uncaughtException", (error) => {
  console.error("❌ Необработанное исключение:", error);
});

process.on("unhandledRejection", (error) => {
  console.error("❌ Необработанный промис:", error);
});
