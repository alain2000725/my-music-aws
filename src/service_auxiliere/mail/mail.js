const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '.env') });
const express = require('express');
const nodemailer = require('nodemailer');

const AWS = require('aws-sdk');
const secretsManager = new AWS.SecretsManager({
  region: process.env.AWS_REGION || 'us-east-1'
});

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 4001;
let smtpConfig = null;

async function getSMTPConfig() {
  if (smtpConfig) return smtpConfig;

  try {
    const secretId = process.env.SMTP_SECRET_ARN || 'my-music/smtp';
    const secret = await secretsManager.getSecretValue({
      SecretId: secretId
    }).promise();
    smtpConfig = JSON.parse(secret.SecretString);
    return smtpConfig;
  } catch (error) {
    console.warn('Impossible de récupérer les secrets SMTP depuis AWS, utilisation des variables d\'environnement:', error.message);
    smtpConfig = {
      SMTP_HOST: process.env.SMTP_HOST || 'smtp.hostinger.com',
      SMTP_PORT: process.env.SMTP_PORT || '465',
      SMTP_USERNAME: process.env.SMTP_USERNAME || '',
      SMTP_PASSWORD: process.env.SMTP_PASSWORD || '',
      SMTP_FROM_EMAIL: process.env.SMTP_FROM_EMAIL || 'no-reply@my-music.app',
      SMTP_FROM_NAME: process.env.SMTP_FROM_NAME || 'My Music'
    };
    return smtpConfig;
  }
}

app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'mail' });
});

app.post('/send', async (req, res) => {
  try {
    const { to, subject, text, html } = req.body;

    if (!to || !subject || (!text && !html)) {
      return res.status(400).json({ error: 'Paramètres invalides' });
    }

    const config = await getSMTPConfig();

    const smtpPort = Number(config.SMTP_PORT || 587);
    const transporter = nodemailer.createTransport({
      host: config.SMTP_HOST || 'smtp.example.com',
      port: smtpPort,
      secure: smtpPort === 465,
      auth: {
        user: config.SMTP_USERNAME || 'user@example.com',
        pass: config.SMTP_PASSWORD || 'password'
      }
    });

    const fromName = config.SMTP_FROM_NAME || 'My Music';
    const fromEmail = config.SMTP_FROM_EMAIL || 'no-reply@my-music.app';

    await transporter.sendMail({
      from: `"${fromName}" <${fromEmail}>`,
      to,
      subject,
      text,
      html
    });

    res.status(200).json({ success: true, message: 'Email envoyé' });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Échec d\'envoi de l\'email' });
  }
});

app.listen(PORT, () => {
  console.log(`Microservice mail démarré sur le port ${PORT}`);
});
