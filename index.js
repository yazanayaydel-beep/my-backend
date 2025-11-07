const functions = require('firebase-functions');
const express = require('express');
const cors = require('cors');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const admin = require('firebase-admin');

admin.initializeApp();

const db = admin.firestore();

const CustomerModel = require('../models/Customer');
const ProductModel = require('../models/Product');
const OrderModel = require('../models/Order');
const AdministratorModel = require('../models/Administrator');
const SellerModel = require('../models/Seller');
const CategoryModel = require('../models/Category');
const BrandModel = require('../models/Brand');
const OrderItemModel = require('../models/OrderItem');
const PaymentModel = require('../models/Payment');
const PaymentMethodModel = require('../models/PaymentMethod');

const Customer = CustomerModel(db);
const Product = ProductModel(db);
const Order = OrderModel(db, Product);
const Administrator = AdministratorModel(db);
const Seller = SellerModel(db);
const Category = CategoryModel(db);
const Brand = BrandModel(db);
const OrderItem = OrderItemModel(db);
const Payment = PaymentModel(db);
const PaymentMethod = PaymentMethodModel(db);

const authMiddleware = require('../middleware/auth');
const auth = authMiddleware(Customer);

const app = express();
const JWT_SECRET = functions.config().app ? functions.config().app.jwt_secret : 'your_super_secret_jwt_key_here';

app.use(cors({ origin: true }));

// Initialize default admin
(async () => {
  try {
    const adminExists = await Administrator.findOne({ email: 'admin@example.com' });
    if (!adminExists) {
      await Administrator.create({
        name: 'Admin',
        email: 'admin@example.com',
        password: 'admin123'
      });
      console.log('Default admin created: admin@example.com / admin123');
    }
  } catch (error) {
    console.error('Error creating default admin:', error);
  }
})();

// Initialize default customer
(async () => {
  try {
    const customerExists = await Customer.findOne({ email: 'admin@example.com' });
    if (!customerExists) {
      await Customer.create({
        name: 'Admin',
        email: 'admin@example.com',
        address: 'Default Address',
        phone: '1234567890',
        password: 'admin123'
      });
      console.log('Default customer created: admin@example.com / admin123');
    }
  } catch (error) {
    console.error('Error creating default customer:', error);
  }
})();

// File upload setup for Firebase Functions
const storage = multer.memoryStorage();
const upload = multer({ storage });

app.post('/upload', (req, res) => {
  const uploadSingle = upload.single('image');

  uploadSingle(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message });
    }

    if (!req.file) {
      return res.status(400).json({ success: false, message: 'No file uploaded' });
    }

    try {
      const bucket = admin.storage().bucket();
      const fileName = `uploads/${Date.now()}-${Math.random().toString(36).substr(2, 9)}${path.extname(req.file.originalname)}`;
      const file = bucket.file(fileName);

      await file.save(req.file.buffer, {
        metadata: {
          contentType: req.file.mimetype,
        },
        public: true,
      });

      const url = `https://storage.googleapis.com/${bucket.name}/${fileName}`;
      res.json({ success: true, url });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
});

app.post('/upload/many', auth, (req, res) => {
  if (!req.user || !req.user.isAdmin) {
    return res.status(403).json({ success: false, message: 'Access denied' });
  }

  const uploadMany = upload.array('images', 8);

  uploadMany(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ success: false, message: err.message });
    }

    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ success: false, message: 'No files uploaded' });
    }

    try {
      const bucket = admin.storage().bucket();
      const urls = [];

      for (const file of req.files) {
        const fileName = `uploads/${Date.now()}-${Math.random().toString(36).substr(2, 9)}${path.extname(file.originalname)}`;
        const bucketFile = bucket.file(fileName);

        await bucketFile.save(file.buffer, {
          metadata: {
            contentType: file.mimetype,
          },
          public: true,
        });

        const url = `https://storage.googleapis.com/${bucket.name}/${fileName}`;
        urls.push(url);
      }

      res.json({ success: true, urls });
    } catch (error) {
      res.status(500).json({ success: false, message: error.message });
    }
  });
});

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/', (req, res) => {
  res.json({
    server: 'E-commerce API Server - Firebase Functions',
    version: '1.0.0',
    endpoints: {
      auth: ['POST /auth/register', 'POST /auth/login'],
      products: ['GET /products', 'POST /products', 'DELETE /products/:id'],
      orders: ['GET /orders', 'POST /orders', 'PUT /orders/:id/status'],
      uploads: ['POST /upload', 'POST /upload/many'],
      status: 'GET /status'
    }
  });
});

app.post('/auth/register', async (req, res) => {
  try {
    const { username, email, password } = req.body;

    if (!username || !email || !password) {
      return res.status(400).json({ success: false, message: 'All fields are required' });
    }

    const newCustomer = await Customer.create({
      name: username,
      email,
      address: 'Default Address',
      phone: '0000000000',
      password
    });

    const token = jwt.sign({ id: newCustomer._id }, JWT_SECRET, { expiresIn: '7d' });

    res.status(201).json({
      success: true,
      token,
      user: {
        id: newCustomer._id,
        username: newCustomer.name,
        email: newCustomer.email
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({ success: false, message: 'Email and password are required' });
    }

    const customer = await Customer.findOne({ email: email.toLowerCase().trim() });

    if (!customer || !(await customer.correctPassword(password))) {
      return res.status(401).json({ success: false, message: 'Invalid email or password' });
    }

    const token = jwt.sign({ id: customer._id }, JWT_SECRET, { expiresIn: '7d' });

    res.json({
      success: true,
      token,
      user: {
        id: customer._id,
        username: customer.name,
        email: customer.email,
        isAdmin: customer.email === 'admin@example.com'
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/status', async (req, res) => {
  try {
    res.json({
      success: true,
      database: {
        connected: true,
        status: 'Connected to Firebase Firestore',
        totalUsers: 0
      }
    });
  } catch (error) {
    res.json({
      success: false,
      database: {
        connected: false,
        status: 'Error with Firebase Firestore',
        error: error.message
      }
    });
  }
});

app.get('/categories', async (req, res) => {
  try {
    const categories = await Category.find();
    res.json({ success: true, categories });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/products', async (req, res) => {
  try {
    const products = await Product.find();
    res.json({ success: true, products });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/products', auth, async (req, res) => {
  try {
    const product = await Product.create(req.body);
    res.status(201).json({ success: true, product });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.delete('/products/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;
    await Product.deleteOne({ _id: id });
    res.json({ success: true, message: 'Product deleted' });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.get('/orders', auth, async (req, res) => {
  try {
    const orders = await Order.find();
    console.log('Orders API response:', { success: true, ordersCount: orders.length, orders });
    res.json({ success: true, orders });
  } catch (error) {
    console.error('Orders API error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.post('/orders', async (req, res) => {
  try {
    const orderData = {
      customerName: req.body.customerName,
      customerEmail: req.body.customerEmail,
      customerId: req.body.customerId || 'default-customer-id',
      items: req.body.items || [],
      total: req.body.total || 0,
      shippingAddress: req.body.shippingAddress || {},
      paymentMethod: req.body.paymentMethod || 'cash',
      notes: req.body.notes || '',
      status: req.body.status || 'قيد التجهيز',
      approvalStatus: req.body.approvalStatus || 'pending'
    };

    Object.keys(orderData).forEach(key => {
      if (orderData[key] === undefined || orderData[key] === null) {
        delete orderData[key];
      }
    });

    console.log('Creating order with data:', orderData);

    const order = await Order.create(orderData);
    res.status(201).json({ success: true, order });
  } catch (error) {
    console.error('Order creation error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.put('/orders/:id/status', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    const order = await Order.findByIdAndUpdate(id, { status });
    if (!order) {
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    res.json({ success: true, order });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

app.put('/orders/:id/approval', auth, async (req, res) => {
  try {
    const { id } = req.params;
    const { approvalStatus } = req.body;

    console.log('Approval update request:', { id, approvalStatus });

    const order = await Order.findByIdAndUpdate(id, { approvalStatus });
    if (!order) {
      console.log('Order not found:', id);
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    console.log('Order updated successfully:', order);
    res.json({ success: true, order });
  } catch (error) {
    console.error('Approval update error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

app.delete('/orders/:id', auth, async (req, res) => {
  try {
    const { id } = req.params;

    console.log('Delete order request:', id);

    const order = await Order.findById(id);
    if (!order) {
      console.log('Order not found for deletion:', id);
      return res.status(404).json({ success: false, message: 'Order not found' });
    }

    await Order.deleteOne(id);
    console.log('Order deleted successfully:', id);

    res.json({ success: true, message: 'Order deleted successfully' });
  } catch (error) {
    console.error('Order deletion error:', error);
    res.status(500).json({ success: false, message: error.message });
  }
});

exports.api = functions.https.onRequest(app);