const express = require('express');
const multer = require('multer');
const csv = require('csv-parser');
const fs = require('fs');
const path = require('path');

const app = express();
const uploadDir = path.join(__dirname, 'uploads');
if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir);

const upload = multer({ dest: uploadDir });
app.use(express.static('public'));

// === JSON PARSERS ===
function parseFollowingJSON(data) {
  if (data?.relationships_following?.length) {
    return data.relationships_following
      .map(item => item.title?.trim().toLowerCase())
      .filter(Boolean);
  }
  return [];
}

function parseFollowersJSON(data) {
  if (Array.isArray(data)) {
    return data
      .map(item => item.string_list_data?.[0]?.value?.trim().toLowerCase())
      .filter(Boolean);
  }
  return [];
}

// === CSV PARSERS ===
function clean(str) {
  return (str || '')
    .replace(/[\r\n\t\u200E\u200F\x00-\x1F]/g, '')
    .trim()
    .toLowerCase();
}

function parseFollowingCSV(filePath) {
  return new Promise((resolve, reject) => {
    const results = [];
    fs.createReadStream(filePath)
      .pipe(csv())
      .on('data', row => {
        const u = clean(row.title);
        if (u) results.push(u);
      })
      .on('end', () => resolve(results))
      .on('error', reject);
  });
}

function parseFollowersCSV(filePath) {
  return new Promise((resolve, reject) => {
    const results = [];
    fs.createReadStream(filePath)
      .pipe(csv())
      .on('data', row => {
        const u = clean(row['string_list_data/0/value']);
        if (u) results.push(u);
      })
      .on('end', () => resolve(results))
      .on('error', reject);
  });
}

// === MAIN ROUTE ===
app.post('/compare', upload.fields([
  { name: 'following', maxCount: 1 },
  { name: 'followers', maxCount: 1 }
]), async (req, res) => {
  try {
    const followingFile = req.files.following[0];
    const followersFile = req.files.followers[0];

    let following = [], followers = [];

    // Parse based on extension
    if (followingFile.originalname.endsWith('.json')) {
      const data = JSON.parse(fs.readFileSync(followingFile.path, 'utf8'));
      following = parseFollowingJSON(data);
    } else {
      following = await parseFollowingCSV(followingFile.path);
    }

    if (followersFile.originalname.endsWith('.json')) {
      const data = JSON.parse(fs.readFileSync(followersFile.path, 'utf8'));
      followers = parseFollowersJSON(data);
    } else {
      followers = await parseFollowersCSV(followersFile.path);
    }

    // Compare
    const followerSet = new Set(followers);
    const notFollowingBack = following.filter(u => !followerSet.has(u)).sort();

    // Save result for download
    const resultPath = path.join(uploadDir, `result-${Date.now()}.txt`);
    fs.writeFileSync(resultPath, notFollowingBack.join('\n'));

    // Cleanup
    fs.unlinkSync(followingFile.path);
    fs.unlinkSync(followersFile.path);

    res.json({
      notFollowingBack,
      counts: {
        following: following.length,
        followers: followers.length,
        notFollowingBack: notFollowingBack.length
      },
      downloadUrl: `/download?file=${path.basename(resultPath)}`
    });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Gagal memproses file. Pastikan format sesuai ekspor Instagram.' });
  }
});

// Download endpoint
app.get('/download', (req, res) => {
  const filename = req.query.file;
  const filePath = path.join(uploadDir, filename);
  if (fs.existsSync(filePath)) {
    res.download(filePath, 'tidak_follow_back.txt', () => {
      fs.unlinkSync(filePath); // delete after download
    });
  } else {
    res.status(404).send('File tidak ditemukan.');
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`✅ Server berjalan di http://localhost:${PORT}`);
});