const Busboy = require('busboy');
const fs = require('fs');
const path = require('path');
const AWS = require('aws-sdk');

// MODIFICATION: Configuration S3
const s3 = new AWS.S3({
  region: process.env.AWS_REGION || 'us-east-1'
});
const S3_BUCKET = process.env.S3_BUCKET;
const CLOUDFRONT_URL = process.env.CLOUDFRONT_URL || '';

const useS3 = !!S3_BUCKET;

const uploadDir = path.join(__dirname, '..', '..', '..', 'uploads');

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

async function uploadToS3(file, filename, mimeType) {
  const params = {
    Bucket: S3_BUCKET,
    Key: `uploads/${filename}`,
    Body: file,
    ContentType: mimeType
  };
  const result = await s3.upload(params).promise();
  return result.Location;
}

function handleUpload(req, res) {
  if (req.method !== 'POST') {
    res.writeHead(405, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: false, error: 'Méthode non autorisée' }));
    return;
  }

  let busboy;
  try {
    busboy = Busboy({ headers: req.headers });
  } catch (error) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: false, error: 'Entêtes multipart invalides' }));
    return;
  }

  let fileSaved = false;
  let filename = '';
  let fileBuffer = null;
  let fileMimeType = '';
  let writeStreamError = null;

  busboy.on('file', (name, file, info) => {
    const { filename: originalName, mimeType } = info;
    const allowedTypes = [
      'image/jpeg', 'image/png', 'image/webp', 'image/jpg',
      'audio/mpeg', 'audio/mp3', 'audio/wav', 'audio/x-wav',
      'audio/ogg', 'audio/mp4', 'video/mp4'
    ];

    if (!allowedTypes.includes(mimeType)) {
      file.resume();
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Type de fichier non autorisé' }));
      return;
    }

    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1e9);
    filename = uniqueSuffix + path.extname(originalName);
    fileMimeType = mimeType;

    const chunks = [];
    file.on('data', (chunk) => {
      chunks.push(chunk);
    });

    file.on('end', () => {
      fileBuffer = Buffer.concat(chunks);

      if (useS3) {
        uploadToS3(fileBuffer, filename, mimeType)
          .then((url) => {
            fileSaved = true;
            if (!res.writableEnded) {
              const fileUrl = CLOUDFRONT_URL ? `${CLOUDFRONT_URL}/uploads/${filename}` : url;
              res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({
                success: true,
                fileName: filename,
                path: `/uploads/${filename}`,
                url: fileUrl,
                size: fileBuffer.length,
                mimeType: mimeType
              }));
            }
          })
          .catch((err) => {
            writeStreamError = err;
            if (!res.writableEnded) {
              res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ success: false, error: 'Erreur lors de l\'upload S3 : ' + err.message }));
            }
          });
      } else {
        const saveTo = path.join(uploadDir, filename);
        const fstream = fs.createWriteStream(saveTo);
        fstream.write(fileBuffer);
        fstream.end();

        fstream.on('error', (err) => {
          writeStreamError = err;
        });

        fstream.on('finish', () => {
          fileSaved = true;
          if (!res.writableEnded) {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
              success: true,
              fileName: filename,
              path: `/uploads/${filename}`,
              url: `/uploads/${filename}`,
              size: fileBuffer.length,
              mimeType: mimeType
            }));
          }
        });
      }
    });

    file.on('error', (err) => {
      writeStreamError = err;
    });
  });

  busboy.on('error', (err) => {
    if (!res.writableEnded) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
  });

  busboy.on('finish', () => {
    if (res.writableEnded) return;

    if (writeStreamError) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Erreur lors de la sauvegarde du fichier : ' + writeStreamError.message }));
      return;
    }

    if (!fileSaved && !res.writableEnded) {
      res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ success: false, error: 'Aucun fichier reçu' }));
    }
  });

  req.pipe(busboy);
}

module.exports = {
  handleUpload
};
