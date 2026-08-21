// Force Node.js to use Google DNS for MongoDB Atlas SRV resolution
const dns = require('dns');
dns.setServers(['8.8.8.8', '8.8.4.4']);

const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const nodemailer = require('nodemailer');
const axios = require('axios');
const path = require('path');
require('dotenv').config();

const app = express();
app.use(cors());
app.use(express.json());

// Serve static files (index.html, free.html, images, CSS, JS)
app.use(express.static(__dirname));

const MONGO_URI = process.env.MONGO_URI || "mongodb+srv://<username>:<password>@cluster0.mongodb.net/golden_hours_gym?retryWrites=true&w=majority";

mongoose.connect(MONGO_URI)
  .then(() => console.log('✅ Connected to MongoDB Atlas Cloud Database'))
  .catch((err) => console.error('❌ MongoDB Error:', err.message));

// Nodemailer Transporter Setup
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.EMAIL_USER || 'kingjames01277@gmail.com',
    pass: process.env.EMAIL_APP_PASSWORD
  }
});

// Enhanced Schema with Revenue Tracking
const MemberSchema = new mongoose.Schema({
  fullName: { type: String, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true },
  phone: { type: String, trim: true },
  
  // Membership & Upsell Details
  chosenPlan: { type: String },
  commitmentMonths: { type: Number },
  addonPT: { type: Boolean, default: false },
  addonDiet: { type: Boolean, default: false },
  referralCode: { type: String, default: '' },
  
  paymentMethod: { type: String, required: true },
  amountPaid: { type: String, default: '₹0.00' },
  status: { type: String, default: 'ACTIVE' },
  
  createdAt: { type: Date, default: Date.now }
});

const Member = mongoose.model('Member', MemberSchema);

// Registration Endpoint
app.post('/api/register-member', async (req, res) => {
  try {
    const payload = req.body;
    
    // Process Full Name & Phone
    if (!payload.fullName && (payload.firstName || payload.lastName)) {
      payload.fullName = `${payload.firstName || ''} ${payload.lastName || ''}`.trim();
    }
    if (!payload.phone && payload.cellPhone) {
      payload.phone = payload.cellPhone;
    }

    // 1. Save to MongoDB
    const newMember = new Member(payload);
    const savedMember = await newMember.save();

    console.log(`💰 [REVENUE EVENT]: ${savedMember.fullName} enrolled via ${savedMember.paymentMethod} - Total: ${savedMember.amountPaid}`);

    // 2. Push Lead/Customer to HubSpot CRM (Optional)
    if (process.env.HUBSPOT_ACCESS_TOKEN) {
      try {
        const isFreeTrial = savedMember.paymentMethod === 'FREE_TRIAL_PASS';
        await axios.post(
          'https://api.hubapi.com/crm/v3/objects/contacts',
          {
            properties: {
              firstname: savedMember.fullName,
              phone: savedMember.phone,
              email: savedMember.email,
              lifecyclestage: isFreeTrial ? 'lead' : 'customer'
            }
          },
          {
            headers: {
              Authorization: `Bearer ${process.env.HUBSPOT_ACCESS_TOKEN}`,
              'Content-Type': 'application/json'
            }
          }
        );
      } catch (crmErr) {
        console.error('⚠️ HubSpot Integration Notice:', crmErr.response ? crmErr.response.data : crmErr.message);
      }
    }

    // 3. Send Automatic Email Receipt to User (Wrapped in try...catch so missing/bad pass won't crash registration)
    if (process.env.EMAIL_APP_PASSWORD) {
      try {
        const isFreeTrial = savedMember.paymentMethod === 'FREE_TRIAL_PASS';
        
        const receiptHtml = `
          <div style="font-family: Arial, sans-serif; max-width: 600px; margin: auto; padding: 20px; border: 1px solid #e0e0e0; border-radius: 10px;">
            <h2 style="color: #ffb703; text-align: center; background: #000; padding: 15px; border-radius: 5px; margin-top: 0;">GOLDEN HOURS GYM</h2>
            <h3 style="color: #333; text-align: center;">${isFreeTrial ? 'FREE TRIAL PASS CONFIRMATION' : 'MEMBERSHIP REGISTRATION RECEIPT'}</h3>
            <p>Hi <strong>${savedMember.fullName}</strong>,</p>
            <p>${isFreeTrial ? 'Your free trial pass has been activated successfully!' : 'Thank you for your payment! Welcome to Golden Hours Gym.'}</p>
            
            <div style="background: #f8f9fa; padding: 15px; border-left: 4px solid ${isFreeTrial ? '#ffb703' : '#28a745'}; margin: 20px 0;">
              <p style="margin: 5px 0;"><strong>Name:</strong> ${savedMember.fullName}</p>
              <p style="margin: 5px 0;"><strong>Phone:</strong> ${savedMember.phone || 'N/A'}</p>
              <p style="margin: 5px 0;"><strong>Plan / Pass:</strong> ${savedMember.chosenPlan || (isFreeTrial ? '1-Day Trial Pass' : 'Standard Access')}</p>
              <p style="margin: 5px 0;"><strong>Payment Method:</strong> ${savedMember.paymentMethod}</p>
              <p style="margin: 5px 0;"><strong>Amount Paid:</strong> ${savedMember.amountPaid}</p>
              <p style="margin: 5px 0;"><strong>Status:</strong> <span style="color: green; font-weight: bold;">ACTIVE</span></p>
            </div>

            <p style="font-size: 14px; color: #555;">Please present this email or a digital copy at the front desk upon arrival.</p>
            <hr style="border: none; border-top: 1px solid #eee; margin: 20px 0;">
            <p style="font-size: 12px; color: #888; text-align: center;">Powered by VFF STUDIO Digital Infrastructure</p>
          </div>
        `;

        await transporter.sendMail({
          from: '"Golden Hours Gym" <kingjames01277@gmail.com>',
          to: savedMember.email,
          subject: isFreeTrial ? '🏋️ Your Free Trial Pass - Golden Hours Gym' : `💳 Membership Receipt (${savedMember.amountPaid}) - Golden Hours Gym`,
          html: receiptHtml
        });
      } catch (emailErr) {
        console.error('⚠️ Nodemailer Notice (Handled):', emailErr.message);
      }
    } else {
      console.log(`✉️ [DEV MODE]: Skipped sending email to ${savedMember.email} (No EMAIL_APP_PASSWORD set).`);
    }

    return res.status(201).json({
      success: true,
      message: 'Member registered successfully.',
      memberId: savedMember._id
    });
  } catch (error) {
    console.error('❌ Error registering member:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
});

// Admin Analytics Endpoint
app.get('/api/admin/revenue-stats', async (req, res) => {
  try {
    const totalMembers = await Member.countDocuments();
    const freePasses = await Member.countDocuments({ paymentMethod: 'FREE_TRIAL_PASS' });
    const ptUpsells = await Member.countDocuments({ addonPT: true });
    const dietUpsells = await Member.countDocuments({ addonDiet: true });

    res.status(200).json({
      success: true,
      stats: {
        totalRegistrations: totalMembers,
        freePassLeads: freePasses,
        personalTrainingUpsells: ptUpsells,
        dietPlanUpsells: dietUpsells
      }
    });
  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

// Default Route (Serves index.html)
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`🚀 Profit-Optimized Server active on port ${PORT}`));