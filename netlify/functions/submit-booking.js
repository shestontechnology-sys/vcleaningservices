/**
 * V Cleaning Services - Booking Submission Serverless Function
 * 
 * Handles 3 notification channels:
 * 1. Email notification to admin via Gmail SMTP
 * 2. WhatsApp notification via WhatsApp Business Cloud API
 * 3. Google Sheets logging for booking records
 * 
 * Deploy on Netlify Functions. Configure env vars in Netlify Dashboard.
 */

import nodemailer from 'nodemailer';
import { google } from 'googleapis';

export async function handler(event) {
  // Handle CORS preflight
  const headers = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Content-Type': 'application/json'
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers, body: '' };
  }

  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers, body: JSON.stringify({ error: 'Method Not Allowed' }) };
  }

  let booking;
  try {
    booking = JSON.parse(event.body);
  } catch {
    return { statusCode: 400, headers, body: JSON.stringify({ error: 'Invalid JSON body' }) };
  }

  const results = { email: false, whatsapp: false, sheets: false };
  const errors = [];

  // ═══════════════════════════════════════════════
  // 1. EMAIL NOTIFICATION via Gmail SMTP
  // ═══════════════════════════════════════════════
  try {
    const gmailUser = process.env.GMAIL_USER;
    const gmailAppPassword = process.env.GMAIL_APP_PASSWORD;
    const notificationEmail = process.env.NOTIFICATION_EMAIL || gmailUser;

    if (gmailUser && gmailAppPassword) {
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: {
          user: gmailUser,
          pass: gmailAppPassword
        }
      });

      const emailHTML = buildEmailHTML(booking);

      await transporter.sendMail({
        from: `"V Cleaning Services Booking" <${gmailUser}>`,
        to: notificationEmail,
        subject: `🧹 New Booking: ${booking.bookingId} | ${booking.serviceTitle} | ${booking.customer?.fullName || 'Customer'}`,
        html: emailHTML
      });

      results.email = true;
      console.log('✅ Email notification sent successfully');
    } else {
      console.log('⚠️ Email skipped: GMAIL_USER or GMAIL_APP_PASSWORD not configured');
    }
  } catch (err) {
    console.error('❌ Email error:', err.message);
    errors.push(`Email: ${err.message}`);
  }

  // ═══════════════════════════════════════════════
  // 2. WHATSAPP NOTIFICATION via Cloud API
  // ═══════════════════════════════════════════════
  try {
    const waToken = process.env.WHATSAPP_API_TOKEN;
    const waPhoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
    const waRecipient = process.env.WHATSAPP_RECIPIENT_NUMBER;

    if (waToken && waPhoneNumberId && waRecipient) {
      const message = buildWhatsAppMessage(booking);

      const response = await fetch(
        `https://graph.facebook.com/v21.0/${waPhoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${waToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: waRecipient,
            type: 'text',
            text: { body: message }
          })
        }
      );

      if (response.ok) {
        results.whatsapp = true;
        console.log('✅ WhatsApp notification sent successfully');
      } else {
        const errData = await response.text();
        console.error('❌ WhatsApp API response:', errData);
        errors.push(`WhatsApp: ${errData}`);
      }
    } else {
      console.log('⚠️ WhatsApp skipped: API credentials not configured');
    }
  } catch (err) {
    console.error('❌ WhatsApp error:', err.message);
    errors.push(`WhatsApp: ${err.message}`);
  }

  // ═══════════════════════════════════════════════
  // 3. GOOGLE SHEETS LOGGING
  // ═══════════════════════════════════════════════
  try {
    const sheetsId = process.env.GOOGLE_SHEETS_ID;
    const serviceAccountKey = process.env.GOOGLE_SERVICE_ACCOUNT_KEY;

    if (sheetsId && serviceAccountKey) {
      let credentials;
      try {
        credentials = JSON.parse(serviceAccountKey);
      } catch {
        credentials = JSON.parse(Buffer.from(serviceAccountKey, 'base64').toString());
      }

      const auth = new google.auth.GoogleAuth({
        credentials,
        scopes: ['https://www.googleapis.com/auth/spreadsheets']
      });

      const sheets = google.sheets({ version: 'v4', auth });

      const timestamp = new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

      const row = [
        timestamp,
        booking.bookingId || '',
        booking.serviceTitle || '',
        booking.propertyType || '',
        booking.size || '',
        booking.occupancyStatus || '',
        booking.pricingDetails || '',
        (booking.addOns || []).join(', '),
        booking.date || '',
        booking.timeSlot || '',
        booking.customer?.fullName || '',
        booking.customer?.phone || '',
        booking.customer?.email || '',
        booking.customer?.city || '',
        booking.customer?.address || '',
        booking.customer?.specialInstructions || '',
        `₹${booking.estimatedPrice || 0}`,
        booking.promoApplied || 'None',
        'New' // Status column
      ];

      await sheets.spreadsheets.values.append({
        spreadsheetId: sheetsId,
        range: 'Bookings!A:S',
        valueInputOption: 'USER_ENTERED',
        insertDataOption: 'INSERT_ROWS',
        requestBody: { values: [row] }
      });

      results.sheets = true;
      console.log('✅ Google Sheets booking logged successfully');
    } else {
      console.log('⚠️ Google Sheets skipped: credentials not configured');
    }
  } catch (err) {
    console.error('❌ Google Sheets error:', err.message);
    errors.push(`Sheets: ${err.message}`);
  }

  // ═══════════════════════════════════════════════
  // RESPONSE
  // ═══════════════════════════════════════════════
  const anySuccess = results.email || results.whatsapp || results.sheets;

  return {
    statusCode: anySuccess ? 200 : 500,
    headers,
    body: JSON.stringify({
      success: anySuccess,
      bookingId: booking.bookingId,
      notifications: results,
      errors: errors.length > 0 ? errors : undefined
    })
  };
}


// ═══════════════════════════════════════════════════
// EMAIL HTML TEMPLATE
// ═══════════════════════════════════════════════════
function buildEmailHTML(booking) {
  const addOnsText = (booking.addOns || []).filter(Boolean).join(', ') || 'None';
  
  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <style>
    body { font-family: 'Segoe UI', Arial, sans-serif; background: #F5F5F4; margin: 0; padding: 20px; }
    .container { max-width: 600px; margin: 0 auto; background: #FFFFFF; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.08); }
    .header { background: linear-gradient(135deg, #1C1917, #431407); padding: 28px; text-align: center; }
    .header h1 { color: #FFFFFF; font-size: 22px; margin: 0 0 4px; }
    .header p { color: #FB923C; font-size: 13px; margin: 0; letter-spacing: 1px; }
    .badge { display: inline-block; background: #EA580C; color: white; padding: 6px 18px; border-radius: 20px; font-size: 14px; font-weight: 700; margin: 16px 0; }
    .body { padding: 28px; }
    .ref-id { background: #FFF7ED; border: 1.5px solid #FDBA74; border-radius: 10px; padding: 14px 20px; text-align: center; margin-bottom: 24px; }
    .ref-id .label { font-size: 12px; color: #9A3412; font-weight: 600; }
    .ref-id .value { font-size: 24px; font-weight: 800; color: #EA580C; }
    table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
    td { padding: 10px 14px; font-size: 14px; border-bottom: 1px solid #F3F4F6; }
    td.label { color: #6B7280; font-weight: 600; width: 42%; background: #FAFAF9; }
    td.value { color: #1C1917; font-weight: 700; }
    .price { font-size: 28px; color: #16A34A; font-weight: 800; text-align: center; padding: 16px; background: #F0FDF4; border-radius: 10px; margin: 16px 0; }
    .footer { background: #F5F5F4; padding: 20px; text-align: center; font-size: 12px; color: #9CA3AF; }
    .alert { background: #FEF3C7; border: 1px solid #FDE68A; border-radius: 8px; padding: 12px 16px; font-size: 13px; color: #92400E; margin-top: 16px; }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <h1>🧹 V Cleaning Services</h1>
      <p>NEW BOOKING NOTIFICATION</p>
    </div>
    <div class="body">
      <div style="text-align: center;">
        <span class="badge">📋 NEW BOOKING RECEIVED</span>
      </div>

      <div class="ref-id">
        <div class="label">BOOKING REFERENCE ID</div>
        <div class="value">${booking.bookingId}</div>
      </div>

      <h3 style="color: #1C1917; font-size: 16px; margin-bottom: 12px;">📋 Service Details</h3>
      <table>
        <tr><td class="label">Service</td><td class="value">${booking.serviceTitle}</td></tr>
        <tr><td class="label">Property Type</td><td class="value" style="text-transform: capitalize;">${(booking.propertyType || '').replace(/-/g, ' ')}</td></tr>
        <tr><td class="label">Size / Config</td><td class="value">${booking.pricingDetails || booking.size}</td></tr>
        <tr><td class="label">Occupancy</td><td class="value" style="text-transform: capitalize;">${booking.occupancyStatus || 'N/A'}</td></tr>
        <tr><td class="label">Add-Ons</td><td class="value">${addOnsText}</td></tr>
      </table>

      <h3 style="color: #1C1917; font-size: 16px; margin-bottom: 12px;">📅 Schedule</h3>
      <table>
        <tr><td class="label">Date</td><td class="value">${booking.date}</td></tr>
        <tr><td class="label">Time Slot</td><td class="value">${booking.timeSlot}</td></tr>
      </table>

      <h3 style="color: #1C1917; font-size: 16px; margin-bottom: 12px;">👤 Customer Info</h3>
      <table>
        <tr><td class="label">Full Name</td><td class="value">${booking.customer?.fullName || ''}</td></tr>
        <tr><td class="label">Phone</td><td class="value"><a href="tel:${booking.customer?.phone || ''}">${booking.customer?.phone || ''}</a></td></tr>
        <tr><td class="label">Email</td><td class="value">${booking.customer?.email || 'Not provided'}</td></tr>
        <tr><td class="label">City</td><td class="value">${booking.customer?.city || ''}</td></tr>
        <tr><td class="label">Address</td><td class="value">${booking.customer?.address || ''}</td></tr>
        <tr><td class="label">Special Instructions</td><td class="value">${booking.customer?.specialInstructions || 'None'}</td></tr>
      </table>

      ${booking.promoApplied ? `<div style="font-size: 13px; color: #92400E; background: #FEF3C7; padding: 8px 14px; border-radius: 6px;">🏷️ Promo Applied: <strong>${booking.promoApplied}</strong></div>` : ''}

      <div class="price">₹${(booking.estimatedPrice || 0).toLocaleString('en-IN')}</div>

      <div class="alert">
        ⚡ <strong>ACTION REQUIRED:</strong> Please contact the customer within 30 minutes to confirm crew assignment and schedule.
      </div>
    </div>
    <div class="footer">
      V Cleaning Services | Automated Booking Notification<br>
      This email was sent automatically when a customer placed a booking on vcleaningservices.in
    </div>
  </div>
</body>
</html>`;
}


// ═══════════════════════════════════════════════════
// WHATSAPP MESSAGE TEMPLATE
// ═══════════════════════════════════════════════════
function buildWhatsAppMessage(booking) {
  const addOnsText = (booking.addOns || []).filter(Boolean).join(', ') || 'None';
  
  return `🧹 *NEW BOOKING ALERT*
━━━━━━━━━━━━━━━━━━

📋 *Ref ID:* ${booking.bookingId}
🏠 *Service:* ${booking.serviceTitle}
🏢 *Property:* ${(booking.propertyType || '').replace(/-/g, ' ')} (${booking.size})
📅 *Date:* ${booking.date}
⏰ *Slot:* ${(booking.timeSlot || '').split('(')[0].trim()}
➕ *Add-ons:* ${addOnsText}

👤 *Customer:* ${booking.customer?.fullName || ''}
📞 *Phone:* ${booking.customer?.phone || ''}
📧 *Email:* ${booking.customer?.email || 'N/A'}
📍 *City:* ${booking.customer?.city || ''}
🏠 *Address:* ${booking.customer?.address || ''}
📝 *Notes:* ${booking.customer?.specialInstructions || 'None'}

💰 *Estimated:* ₹${(booking.estimatedPrice || 0).toLocaleString('en-IN')}
${booking.promoApplied ? `🏷️ *Promo:* ${booking.promoApplied}` : ''}

⚡ _Please contact the customer within 30 mins to confirm._

━ V Cleaning Services`;
}
