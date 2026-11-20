import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import { v2 as cloudinary } from 'cloudinary';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const uploadsDir = path.resolve(__dirname, '../uploads');

// Initialize Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME.trim(),
  api_key: process.env.CLOUDINARY_API_KEY.trim(),
  api_secret: process.env.CLOUDINARY_API_SECRET.trim(),
  secure: true
});

async function uploadFile(filePath, filename) {
  const publicId = path.parse(filename).name;
  return new Promise((resolve, reject) => {
    cloudinary.uploader.upload(
      filePath,
      {
        folder: 'srps-gatepass/uploads',
        public_id: publicId,
        resource_type: 'image',
        overwrite: true
      },
      (error, result) => {
        if (error) return reject(error);
        resolve(result);
      }
    );
  });
}

async function run() {
  console.log('Connecting to MongoDB...');
  await mongoose.connect(process.env.MONGODB_URI);
  console.log('MongoDB connected.');

  const files = await fs.readdir(uploadsDir);
  const imageFiles = files.filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f));
  console.log(`Found ${imageFiles.length} image files in ${uploadsDir}`);

  const mapping = {};
  const batchSize = 5;

  for (let i = 0; i < imageFiles.length; i += batchSize) {
    const batch = imageFiles.slice(i, i + batchSize);
    console.log(`Uploading batch ${Math.floor(i / batchSize) + 1} of ${Math.ceil(imageFiles.length / batchSize)} (${batch.length} files)...`);
    
    await Promise.all(batch.map(async (filename) => {
      const filePath = path.join(uploadsDir, filename);
      try {
        const res = await uploadFile(filePath, filename);
        mapping[`/api/uploads/${filename}`] = res.secure_url;
        console.log(`✔ Uploaded: ${filename} -> ${res.secure_url}`);
      } catch (err) {
        console.error(`✘ Failed to upload ${filename}:`, err.message || err);
      }
    }));
  }

  // Save mapping to file for reference / backup
  const mappingPath = path.join(__dirname, 'cloudinary_upload_mapping.json');
  await fs.writeFile(mappingPath, JSON.stringify(mapping, null, 2), 'utf8');
  console.log(`\nMapping saved to ${mappingPath}`);
  console.log(`Total successfully uploaded: ${Object.keys(mapping).length} files.`);

  // Update Database Collections
  const db = mongoose.connection.db;

  console.log('\n--- Updating Database Records ---');

  // 1. Students
  let updatedStudents = 0;
  for (const [localUrl, cloudUrl] of Object.entries(mapping)) {
    const res = await db.collection('students').updateMany(
      { photo: localUrl },
      { $set: { photo: cloudUrl } }
    );
    updatedStudents += res.modifiedCount;
  }
  console.log(`Updated Students: ${updatedStudents}`);

  // 2. Staff Members
  let updatedStaff = 0;
  for (const [localUrl, cloudUrl] of Object.entries(mapping)) {
    const res = await db.collection('staffmembers').updateMany(
      { photo: localUrl },
      { $set: { photo: cloudUrl } }
    );
    updatedStaff += res.modifiedCount;
  }
  console.log(`Updated Staff Members: ${updatedStaff}`);

  // 3. Bus Drivers
  let updatedDrivers = 0;
  for (const [localUrl, cloudUrl] of Object.entries(mapping)) {
    const res = await db.collection('busdrivers').updateMany(
      { photo: localUrl },
      { $set: { photo: cloudUrl } }
    );
    updatedDrivers += res.modifiedCount;
  }
  console.log(`Updated Bus Drivers: ${updatedDrivers}`);

  // 4. Birthday Configs
  let updatedBday = 0;
  for (const [localUrl, cloudUrl] of Object.entries(mapping)) {
    const res = await db.collection('birthdayconfigs').updateMany(
      { background: localUrl },
      { $set: { background: cloudUrl } }
    );
    updatedBday += res.modifiedCount;
  }
  console.log(`Updated Birthday Configs: ${updatedBday}`);

  console.log('\n--- Migration Finished Successfully ---');
  await mongoose.disconnect();
  process.exit(0);
}

run().catch(err => {
  console.error('Fatal error during migration:', err);
  process.exit(1);
});

