import sharp from 'sharp';
import path from 'node:path';
import fs from 'node:fs';
import axios from 'axios';
import {fileURLToPath} from 'node:url';

const uploads = fileURLToPath(new URL('../../uploads/', import.meta.url));
const frameOverlay = fileURLToPath(new URL('./assets/frame_overlay.png', import.meta.url));
const escape = value => String(value || '').replace(/[<>&"']/g, c => ({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;'}[c]));

export function localImage(url) {
  if (!/^\/api\/uploads\/[a-f0-9-]+\.(jpg|png|webp)$/.test(url || '')) throw new Error('Select an uploaded image.');
  return path.join(uploads, path.basename(url));
}

export async function getImageInput(url) {
  if (!url) throw new Error('Image URL is missing.');
  if (/^https?:\/\//i.test(url)) {
    const res = await axios.get(url, { responseType: 'arraybuffer', timeout: 15000 });
    return Buffer.from(res.data);
  }
  return localImage(url);
}

export const TEMPLATES = {
  junior: {
    id: 'junior',
    name: 'Junior Cartoon Celebration',
    category: 'Balvatika & Primary Classes (Classes 1–5)',
    file: 'https://res.cloudinary.com/wtm7u1ie/image/upload/v1795148789/srps-gatepass/uploads/a3fb07dc-0db6-4251-b9bb-3c97facf8ebb.jpg',
    format: 'portrait',
    aspectRatio: '723/1024',
    badgeColor: '#2563eb',
    defaultClasses: ['BALVATIKA 1', 'BALVATIKA 2', 'BALVATIKA 3', '1', '1st', '2', '3', '4', '5']
  },
  senior: {
    id: 'senior',
    name: 'Royal Blue & Gold Senior',
    category: 'Middle & Senior Classes (Classes 6–12)',
    file: 'https://res.cloudinary.com/wtm7u1ie/image/upload/v1795148774/srps-gatepass/uploads/48f2d285-8fdd-445b-81f7-20f50b4450a2.jpg',
    format: 'portrait',
    aspectRatio: '682/1024',
    badgeColor: '#1e3a8a',
    defaultClasses: ['6', '7', '8', '9', '10', '11', '12']
  },
  purple: {
    id: 'purple',
    name: 'Royal Purple Celebration',
    category: 'Alternative Senior Theme (Purple & Gold)',
    file: 'https://res.cloudinary.com/wtm7u1ie/image/upload/v1795148795/srps-gatepass/uploads/c73d738c-8441-4900-b430-8ac40d38bdf8.jpg',
    format: 'portrait',
    aspectRatio: '682/1024',
    badgeColor: '#7e22ce',
    defaultClasses: []
  },
  landscape: {
    id: 'landscape',
    name: 'School Celebration Landscape',
    category: 'Horizontal / Classic Photo Frame Layout',
    file: 'https://res.cloudinary.com/wtm7u1ie/image/upload/v1795148788/srps-gatepass/uploads/b1b0148a-b6f2-4ae6-9687-01b97c1028cc.jpg',
    format: 'landscape',
    aspectRatio: '1000/747',
    badgeColor: '#0d9488',
    defaultClasses: []
  },
  staff: {
    id: 'staff',
    name: 'Teachers & Staff Celebration',
    category: 'Teachers, Faculty & School Staff',
    file: 'https://res.cloudinary.com/wtm7u1ie/image/upload/v1795148779/srps-gatepass/uploads/77f6718e-9400-482a-a921-ef788a1ed7a9.jpg',
    format: 'landscape',
    aspectRatio: '1024/682',
    badgeColor: '#0f2648',
    defaultClasses: []
  }
};

export function resolveStudentTemplateId(person, config = {}) {
  // Staff member / faculty check
  if (person?.employeeId || person?.staffRole || person?.isStaff) {
    return 'staff';
  }

  if (config.templateMode === 'single') {
    return config.selectedTemplate || 'senior';
  }

  // Class-mapped mode: check rules
  const className = String(person?.className || '').trim().toUpperCase();
  const rules = config.classRules || {};

  for (const [tplId, classes] of Object.entries(rules)) {
    if (Array.isArray(classes) && classes.some(c => String(c).trim().toUpperCase() === className)) {
      return tplId;
    }
  }

  // Default fallback based on class
  if (/^(BALVATIKA|[1-5](st|nd|rd|th)?)$/i.test(className)) {
    return 'junior';
  }
  return 'senior';
}

async function renderJuniorCard(student) {
  const width = 723, height = 1024;
  const cx = 361, cy = 465, r = 175;
  const layers = [];

  if (student.photo) {
    try {
      const d = r * 2;
      const mask = Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${r}" cy="${r}" r="${r}" fill="white"/></svg>`);
      const circ = await sharp(await getImageInput(student.photo))
        .rotate()
        .resize(d, d, { fit: 'cover' })
        .composite([{ input: mask, blend: 'dest-in' }])
        .png()
        .toBuffer();
      layers.push({ input: circ, left: cx - r, top: cy - r });
    } catch (e) {
      console.warn('Junior photo render skipped:', e.message);
    }
  }

  const name = String(student.name || 'STUDENT NAME').trim().toUpperCase();
  const fontSize = Math.min(26, Math.max(16, Math.floor(300 / Math.max(name.length, 1) * 1.4)));
  const classText = student.className ? `CLASS ${student.className}${student.section ? ` · ${student.section}` : ''}`.toUpperCase() : '';

  const nameSvg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <filter id="glowJunior" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="1.5" stdDeviation="0.8" flood-color="#002b66" flood-opacity="0.6"/>
    </filter>
  </defs>
  <text x="361" y="711" text-anchor="middle" dominant-baseline="central" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="800" fill="#ffffff" letter-spacing="1" filter="url(#glowJunior)">${escape(name)}</text>
  ${classText ? `<text x="361" y="769" text-anchor="middle" dominant-baseline="central" font-family="Arial, Helvetica, sans-serif" font-size="16" font-weight="700" fill="#ffffff" letter-spacing="0.5">${escape(classText)}</text>` : ''}
</svg>`;
  layers.push({ input: Buffer.from(nameSvg), left: 0, top: 0 });

  return sharp(await getImageInput(TEMPLATES.junior.file)).composite(layers).jpeg({ quality: 95 }).toBuffer();
}

async function renderSeniorCard(student) {
  const width = 682, height = 1024;
  const cx = 341, cy = 460, r = 160;
  const layers = [];

  if (student.photo) {
    try {
      const d = r * 2;
      const mask = Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${r}" cy="${r}" r="${r}" fill="white"/></svg>`);
      const circ = await sharp(await getImageInput(student.photo))
        .rotate()
        .resize(d, d, { fit: 'cover' })
        .composite([{ input: mask, blend: 'dest-in' }])
        .png()
        .toBuffer();
      layers.push({ input: circ, left: cx - r, top: cy - r });
    } catch (e) {
      console.warn('Senior photo render skipped:', e.message);
    }
  }

  const name = String(student.name || 'STUDENT NAME').trim().toUpperCase();
  const fontSize = Math.min(26, Math.max(16, Math.floor(320 / Math.max(name.length, 1) * 1.4)));

  const nameSvg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <filter id="glowSenior" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="1.5" stdDeviation="0.8" flood-color="#000000" flood-opacity="0.7"/>
    </filter>
  </defs>
  <text x="341" y="628" text-anchor="middle" dominant-baseline="central" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="800" fill="#ffffff" letter-spacing="1.5" filter="url(#glowSenior)">${escape(name)}</text>
</svg>`;
  layers.push({ input: Buffer.from(nameSvg), left: 0, top: 0 });

  return sharp(await getImageInput(TEMPLATES.senior.file)).composite(layers).jpeg({ quality: 95 }).toBuffer();
}

async function renderPurpleCard(student) {
  const width = 682, height = 1024;
  const cx = 341, cy = 512, r = 140;
  const layers = [];

  if (student.photo) {
    try {
      const d = r * 2;
      const mask = Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${r}" cy="${r}" r="${r}" fill="white"/></svg>`);
      const circ = await sharp(await getImageInput(student.photo))
        .rotate()
        .resize(d, d, { fit: 'cover' })
        .composite([{ input: mask, blend: 'dest-in' }])
        .png()
        .toBuffer();
      layers.push({ input: circ, left: cx - r, top: cy - r });
    } catch (e) {
      console.warn('Purple photo render skipped:', e.message);
    }
  }

  const name = String(student.name || 'STUDENT NAME').trim().toUpperCase();
  const fontSize = Math.min(24, Math.max(16, Math.floor(300 / Math.max(name.length, 1) * 1.4)));

  const nameBadgeSvg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="purpleRibbon" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#4a0e4e" />
      <stop offset="50%" stop-color="#2a0845" />
      <stop offset="100%" stop-color="#19032a" />
    </linearGradient>
    <filter id="shadowPurple" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="2" stdDeviation="1.5" flood-color="#000000" flood-opacity="0.7"/>
    </filter>
  </defs>
  <rect x="180" y="302" width="322" height="38" rx="7" fill="url(#purpleRibbon)" stroke="#d4af37" stroke-width="1.5" filter="url(#shadowPurple)"/>
  <text x="341" y="323" text-anchor="middle" dominant-baseline="central" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="800" fill="#ffffff" letter-spacing="1.5" filter="url(#shadowPurple)">${escape(name)}</text>
</svg>`;
  layers.push({ input: Buffer.from(nameBadgeSvg), left: 0, top: 0 });

  return sharp(await getImageInput(TEMPLATES.purple.file)).composite(layers).jpeg({ quality: 95 }).toBuffer();
}

async function renderLandscapeCard(student, backgroundUrl) {
  const bgPath = await getImageInput(backgroundUrl || TEMPLATES.landscape.file);
  const bgSharp = sharp(bgPath);
  const meta = await bgSharp.metadata();
  const width = meta.width || 1000;
  const height = meta.height || 747;

  const name = String(student.name || 'STUDENT NAME').trim().toUpperCase();
  const scaleX = width / 1000;
  const scaleY = height / 747;
  const nameX = Math.round(772 * scaleX);
  const nameY = Math.round(464 * scaleY);
  const baseFontSize = Math.min(34, Math.max(18, Math.floor(360 / Math.max(name.length, 1) * 1.5)));
  const fontSize = Math.round(baseFontSize * Math.min(scaleX, scaleY));

  const nameSvg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <filter id="softGlow" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="1.5" stdDeviation="0.8" flood-color="#ffffff" flood-opacity="0.8"/>
    </filter>
  </defs>
  <text x="${nameX}" y="${nameY}" text-anchor="middle" dominant-baseline="central" font-family="Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="800" fill="#082b50" letter-spacing="1" filter="url(#softGlow)">${escape(name)}</text>
</svg>`;

  if (student.photo && fs.existsSync(frameOverlay)) {
    try {
      const photoW = Math.round(440 * scaleX);
      const photoH = Math.round(580 * scaleY);
      const photoBuf = await sharp(await getImageInput(student.photo))
        .rotate()
        .resize(photoW, photoH, { fit: 'cover' })
        .png()
        .toBuffer();

      const rotatedPhoto = await sharp(photoBuf)
        .rotate(-6.5, { background: { r: 0, g: 0, b: 0, alpha: 0 } })
        .png()
        .toBuffer();

      const rotMeta = await sharp(rotatedPhoto).metadata();
      const left = Math.round((265 * scaleX) - ((rotMeta.width || photoW) / 2));
      const top = Math.round((398 * scaleY) - ((rotMeta.height || photoH) / 2));

      return sharp({
        create: { width, height, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 1 } }
      }).composite([
        { input: rotatedPhoto, left: Math.max(0, left), top: Math.max(0, top) },
        { input: frameOverlay, left: 0, top: 0 },
        { input: Buffer.from(nameSvg), left: 0, top: 0 }
      ]).jpeg({ quality: 95 }).toBuffer();
    } catch (err) {
      console.warn('Landscape photo overlay failed, using fallback:', err?.message || err);
    }
  }

  return bgSharp.composite([
    { input: Buffer.from(nameSvg), left: 0, top: 0 }
  ]).jpeg({ quality: 95 }).toBuffer();
}

async function renderStaffCard(person) {
  const width = 1024, height = 682;
  const fw = 239, fh = 254, rx = 18;
  const layers = [];

  if (person?.photo) {
    try {
      const mask = Buffer.from(`<svg width="${fw}" height="${fh}" xmlns="http://www.w3.org/2000/svg"><rect x="0" y="0" width="${fw}" height="${fh}" rx="${rx}" fill="white"/></svg>`);
      const photo = await sharp(await getImageInput(person.photo))
        .rotate()
        .trim()
        .resize(fw, fh, { fit: "cover", position: "top" })
        .composite([{ input: mask, blend: "dest-in" }])
        .png()
        .toBuffer();
      layers.push({ input: photo, left: 107, top: 170 });
    } catch (e) {
      console.warn("Staff photo render skipped:", e.message);
    }
  }

  const name = String(person?.name || "STAFF MEMBER NAME").trim().toUpperCase();
  const rawDesig = person?.designation || (person?.className ? `Class ${person.className} Student` : "Staff Member");
  const designation = String(rawDesig).trim().toUpperCase();

  const nameFontSize = Math.min(22, Math.max(14, Math.floor(260 / Math.max(name.length, 1) * 1.3)));
  const desigFontSize = Math.min(14, Math.max(10, Math.floor(230 / Math.max(designation.length, 1) * 1.1)));

  const textSvg = `<svg width="${width}" height="${height}" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <filter id="goldShineStaff" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="1" stdDeviation="0.6" flood-color="#ffffff" flood-opacity="0.8"/>
      </filter>
    </defs>
    <text x="249" y="446" text-anchor="middle" dominant-baseline="central" font-family="Arial, Helvetica, sans-serif" font-size="${nameFontSize}" font-weight="800" fill="#0f2648" letter-spacing="1" filter="url(#goldShineStaff)">${escape(name)}</text>
    <text x="249" y="468" text-anchor="middle" dominant-baseline="central" font-family="Arial, Helvetica, sans-serif" font-size="${desigFontSize}" font-weight="700" font-style="italic" fill="#3b4252" letter-spacing="0.5">— ${escape(designation)} —</text>
  </svg>`;
  layers.push({ input: Buffer.from(textSvg), left: 0, top: 0 });

  return sharp(await getImageInput(TEMPLATES.staff.file)).composite(layers).jpeg({ quality: 95 }).toBuffer();
}

export async function birthdayCard(student, config = {}, templateIdOverride = null) {
  // If a custom background image was provided that is not one of our standard templates, and no explicit template mode is set:
  const isStandardFile = Object.values(TEMPLATES).some(t => t.file === config.background);
  if (config.background && !isStandardFile && !templateIdOverride && !config.templateMode) {
    return renderLandscapeCard(student, config.background);
  }

  const templateId = templateIdOverride || resolveStudentTemplateId(student, config);

  if (templateId === 'junior') {
    return renderJuniorCard(student);
  }
  if (templateId === 'senior') {
    return renderSeniorCard(student);
  }
  if (templateId === 'purple') {
    return renderPurpleCard(student);
  }
  if (templateId === 'landscape') {
    return renderLandscapeCard(student, config.background);
  }
  if (templateId === 'staff') {
    return renderStaffCard(student);
  }

  // Fallback to configured background or senior
  if (config.background) {
    const bgMeta = await sharp(await getImageInput(config.background)).metadata();
    if ((bgMeta.width || 0) >= (bgMeta.height || 0)) {
      return renderLandscapeCard(student, config.background);
    }
    return renderSeniorCard(student);
  }

  return renderSeniorCard(student);
}
