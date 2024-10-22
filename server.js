const express = require('express');
const mongoose = require('mongoose');
const QRCode = require('qrcode');
const cors = require('cors');
const { v4: uuidv4 } = require('uuid');
const { createCanvas, loadImage } = require('canvas');
const jwt = require('jsonwebtoken');

const app = express();
app.use(cors());
app.use(express.json());

mongoose.connect('mongodb://localhost:27017/QR_Code_Generator', {
  useNewUrlParser: true,
  useUnifiedTopology: true
});

const JWT_SECRET = 'your_jwt_secret_key';

const qrCodeSchema = new mongoose.Schema({
  uniqueCode: String,
  companyName: String,
  url: String,
  plan: String,
  availability: { type: Number, default: 1 },
  purchasedDate: String,
  renewalDate: String,
  qrCodeUrl: String,
  status: { type: Number, default: 1 },
  createdAt: { type: Date, default: Date.now }
});

const QrCode = mongoose.model('QrCode', qrCodeSchema);

const userSchema = new mongoose.Schema({
  username: String,
  password: String,
  token: String
});

const User = mongoose.model('User', userSchema);

app.post('/login', async (req, res) => {
  const { username, password } = req.body;

  try {
    const user = await User.findOne({ username });

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    if (user.password !== password) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    const token = jwt.sign({ id: user._id, username: user.username }, JWT_SECRET, { expiresIn: '1h' });

    user.token = token;
    await user.save();

    res.status(200).json({ message: 'Login successful', token });
  } catch (error) {
    console.error('Error during login:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

const verifyToken = (req, res, next) => {
  const token = req.headers['authorization'];

  if (!token) {
    return res.status(401).json({ message: 'Access denied. No token provided' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    req.user = decoded;
    next();
  } catch (error) {
    res.status(403).json({ message: 'Invalid token' });
  }
};

app.get('/dashboard', verifyToken, (req, res) => {
  res.status(200).json({ message: `Welcome, ${req.user.username}` });
});

app.post('/register', async (req, res) => {
  const { username, password } = req.body;

  try {
    const existingUser = await User.findOne({ username });
    if (existingUser) {
      return res.status(400).json({ message: 'User already exists' });
    }
    const newUser = new User({ username, password });
    await newUser.save();

    res.status(201).json({ message: 'User registered successfully' });
  } catch (error) {
    console.error('Error during registration:', error);
    res.status(500).json({ message: 'Internal server error' });
  }
});

app.post('/create-qr', async (req, res) => {
  try {
    const uniqueCode = uuidv4();

    const qrCodeUrl = await QRCode.toDataURL(`http://localhost:5173/verifyqr/${uniqueCode}`);

    const canvas = createCanvas(400, 500);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const qrImage = await loadImage(qrCodeUrl);
    ctx.drawImage(qrImage, 50, 50, 300, 300);

    ctx.font = '20px Arial';
    ctx.fillStyle = '#000';
    ctx.textAlign = 'center';
    ctx.fillText(uniqueCode, canvas.width / 2, 400);

    const finalImageUrl = canvas.toDataURL();

    const qrCode = new QrCode({ 
      uniqueCode, 
      qrCodeUrl: finalImageUrl,
      status: 1 
    });

    await qrCode.save();

    res.status(201).json({ message: 'QR Code created successfully', uniqueCode, qrCodeUrl: finalImageUrl, status: 1 });
  } catch (error) {
    console.error('Error creating QR code:', error);
    res.status(500).json({ message: 'Error creating QR code', error });
  }
});

app.get('/get-qr', async (req, res) => {
  try {
    const activeQrCodes = await QrCode.find({ status: 1 });
    if (!activeQrCodes.length) {
      return res.status(404).json({ message: 'No QR codes found' });
    }
    res.status(200).json(activeQrCodes);
  } catch (error) {
    res.status(500).json({ message: 'Error fetching QR codes', error });
  }
});

app.post('/delete-qr/:uniqueCode', async (req, res) => {
  const { uniqueCode } = req.params;

  try {
    const updatedQR = await QrCode.findOneAndUpdate(
      { uniqueCode },
      { status: 0 },
      { new: true } 
    );

    if (!updatedQR) {
      return res.status(404).json({ message: 'QR code not found' });
    }

    res.json({ message: 'QR code marked as deleted', qr: updatedQR });
  } catch (error) {
    res.status(500).json({ message: 'Internal server error' });
  }
});

app.post('/update-qr/:uniqueCode', async (req, res) => {
  try {
    const { uniqueCode } = req.params;
    const { companyName, plan, availability, purchasedDate, url } = req.body;

    const qrCode = await QrCode.findOne({ uniqueCode });
    if (!qrCode) {
      return res.status(404).json({ message: 'QR Code not found' });
    }

    qrCode.companyName = companyName || qrCode.companyName;
    qrCode.plan = plan || qrCode.plan;
    qrCode.url = url || qrCode.url;
    qrCode.availability = availability || qrCode.availability;

    if (purchasedDate) {
      qrCode.purchasedDate = purchasedDate;

      const renewalDate = new Date(purchasedDate);
      renewalDate.setFullYear(renewalDate.getFullYear() + 1);
      qrCode.renewalDate = renewalDate.toISOString();
    }

    await qrCode.save();

    res.status(200).json({ message: 'QR Code updated successfully', qrCode });
  } catch (error) {
    console.error('Error updating QR code:', error);
    res.status(500).json({ message: 'Error updating QR code', error });
  }
});

const checkSubscription = async (req, res, next) => {
  const { uniqueCode } = req.params;

  try {
    const qrCode = await QrCode.findOne({ uniqueCode });

    if (!qrCode) {
      return res.status(404).json({ message: 'QR Code not found' });
    }

    const currentDate = new Date();
    const renewalDate = new Date(qrCode.renewalDate);

    if (currentDate > renewalDate) {
      return res.status(403).json({ message: 'Your subscription has expired. Please renew to continue using this service.' });
    }

    next();
  } catch (error) {
    console.error('Error checking subscription:', error);
    return res.status(500).json({ message: 'Error checking subscription', error });
  }
};

app.get('/verify-qr/:uniqueCode', checkSubscription, async (req, res) => {
  try {
    const { uniqueCode } = req.params;
    const qrCode = await QrCode.findOne({ uniqueCode });

    if (!qrCode) {
      return res.status(404).json({ message: 'QR Code not found' });
    }

    const fullUrl = qrCode.url.startsWith('http') ? qrCode.url : `https://${qrCode.url}`;
    res.status(200).json({ url: fullUrl });
  } catch (error) {
    console.error('Error verifying QR code:', error);
    res.status(500).json({ message: 'Error verifying QR code', error });
  }
});

app.get('/expiring-next-month', async (req, res) => {
  try {
    const today = new Date();
    const nextMonth = new Date();
    nextMonth.setMonth(today.getMonth() + 1);

    const expiringQRCodes = await QrCode.find({
      renewalDate: {
        $gte: today.toISOString(),
        $lt: nextMonth.toISOString()
      }
    });

    if (expiringQRCodes.length === 0) {
      return res.status(200).json({ message: 'No QR codes expiring in the next 30 days' });
    }

    res.status(200).json(expiringQRCodes);
  } catch (error) {
    console.error('Error fetching expiring QR codes:', error);
    res.status(500).json({ message: 'Error fetching expiring QR codes' });
  }
});

app.get('/dashboard-count', async (req, res) => {
  try {
    const today = new Date();
    const nextMonth = new Date(today);
    nextMonth.setDate(today.getDate() + 30);

    const totalQrCount = await QrCode.countDocuments({ status: 1 });
    const availableQrCount = await QrCode.countDocuments({ status: 1, availability: 1 });
    const purchasedQrCount = await QrCode.countDocuments({ status: 1, availability: 2 });
    const expiringQrCount = await QrCode.countDocuments({
      status: 1,
      availability: 2,
      renewalDate: { $gte: today, $lte: nextMonth }
    });

    const counts = {
      totalQrCount,
      availableQrCount,
      purchasedQrCount,
      expiringQrCount
    };

    res.status(200).json(counts);
  } catch (error) {
    console.error('Error fetching QR code counts:', error);
    res.status(500).json({ message: 'Error fetching QR code counts', error });
  }
});

app.get('/purchased-qr-codes', async (req, res) => {
  try {
    const purchasedQRCodes = await QrCode.find({
      status: 1,
      availability: 2
    });
    res.status(200).json(purchasedQRCodes);
  } catch (error) {
    console.error('Error fetching purchased QR codes:', error);
    res.status(500).json({ message: 'Error fetching purchased QR codes' });
  }
});

app.listen(5000, () => {
  console.log('Backend server running on port 5000');
});
