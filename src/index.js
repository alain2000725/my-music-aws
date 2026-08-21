const mysql = require('mysql2/promise');

const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

const secretsManager = new SecretsManagerClient({
  region: process.env.AWS_REGION || 'us-east-1'
});

let pool = null;
let cachedSecrets = null;

async function getDatabaseSecrets() {
  if (cachedSecrets) return cachedSecrets;

  try {
    const secretId = process.env.DB_SECRET_ARN || 'my-music/db';
    const command = new GetSecretValueCommand({ SecretId: secretId });
    const response = await secretsManager.send(command);
    cachedSecrets = JSON.parse(response.SecretString);
    return cachedSecrets;
  } catch (error) {
    console.warn('Impossible de récupérer les secrets depuis AWS, utilisation des variables d\'environnement:', error.message);
    cachedSecrets = {
      DB_HOST: process.env.DB_HOST || 'localhost',
      DB_USER: process.env.DB_USER || 'root',
      DB_PASSWORD: process.env.DB_PASSWORD || '',
      DB_NAME: process.env.DB_NAME || 'my_music',
      DB_PORT: process.env.DB_PORT || '3306'
    };
    return cachedSecrets;
  }
}

async function connectToDatabase() {
  if (pool) {
    return pool;
  }

  const secrets = await getDatabaseSecrets();

  const config = {
    host: secrets.DB_HOST,
    port: Number(secrets.DB_PORT || process.env.DB_PORT || 3306),
    user: secrets.DB_USER,
    password: secrets.DB_PASSWORD,
    database: secrets.DB_NAME,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    maxAllowedPacket: 1024 * 1024 * 64,
    connectTimeout: 60000,
    enableKeepAlive: true
  };

  try {
    pool = mysql.createPool(config);
    const connection = await pool.getConnection();
    await connection.ping();
    connection.release();

    console.log(`Connexion à la base de données réussie sur ${config.host}:${config.port}/${config.database}`);
    return pool;
  } catch (error) {
    console.error('Échec de la connexion à la base de données :', error.message);
    throw error;
  }
}

async function closeDatabaseConnection() {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

module.exports = {
  connectToDatabase,
  closeDatabaseConnection
};
