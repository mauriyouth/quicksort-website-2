import { test } from 'node:test';
import assert from 'node:assert/strict';
import { educationEntries, educationEntry, educationLine } from '../apps/admin/src/candidate-intake.ts';

test('education lines read back into degree, school and year', () => {
  assert.deepEqual(educationEntry('MSc Computer Science — Sorbonne — 2013–2015'), { degree: 'MSc Computer Science', school: 'Sorbonne', year: '2013–2015' });
  assert.deepEqual(educationEntry('Master MIAGE · Dauphine | 2016 - 2018'), { degree: 'Master MIAGE', school: 'Dauphine', year: '2016–2018' });
  assert.deepEqual(educationEntry('BSc Mathematics — 2013'), { degree: 'BSc Mathematics', school: '', year: '2013' });
  assert.deepEqual(educationEntry('Bac S'), { degree: 'Bac S', school: '', year: '' });
  // A hyphen inside a name is not a separator.
  assert.deepEqual(educationEntry('Diplôme d\'ingénieur — Télécom Paris-Saclay — 2019'), { degree: 'Diplôme d\'ingénieur', school: 'Télécom Paris-Saclay', year: '2019' });
});

test('an entry is stored as one line, and round-trips', () => {
  const entry = { degree: 'Master MIAGE', school: 'Dauphine', year: '2016 - 2018' };
  assert.equal(educationLine(entry), 'Master MIAGE — Dauphine — 2016–2018');
  assert.deepEqual(educationEntry(educationLine(entry)), { ...entry, year: '2016–2018' });
  assert.equal(educationLine({ degree: 'Bac S', school: '', year: '2012' }), 'Bac S — 2012');
  assert.equal(educationEntries('MSc — Sorbonne — 2015\n\n  Bac S  ').length, 2);
});

test('certifications read as name, issuer and year; languages as language and level', async () => {
  const { certificationEntry, certificationLine, languageEntry, languageLine } = await import('../apps/admin/src/candidate-intake.ts');
  assert.deepEqual(certificationEntry('CKA — CNCF — 2021'), { name: 'CKA', issuer: 'CNCF', year: '2021' });
  assert.deepEqual(certificationEntry('PSM I — 2023'), { name: 'PSM I', issuer: '', year: '2023' });
  assert.deepEqual(certificationEntry('AWS Certified Developer'), { name: 'AWS Certified Developer', issuer: '', year: '' });
  assert.equal(certificationLine({ name: 'PSM I', issuer: 'Scrum.org', year: '2023' }), 'PSM I — Scrum.org — 2023');
  assert.deepEqual(languageEntry('English — C1'), { language: 'English', level: 'C1' });
  assert.deepEqual(languageEntry('French: native'), { language: 'French', level: 'native' });
  assert.deepEqual(languageEntry('Spanish'), { language: 'Spanish', level: '' });
  assert.equal(languageLine({ language: 'English', level: 'C1' }), 'English — C1');
});

test('comma-joined values saved by the old chip editor split back into entries', async () => {
  const { credentialLines } = await import('../apps/admin/src/candidate-intake.ts');
  assert.deepEqual(credentialLines('languages', 'French — native, English — C1'), ['French — native', 'English — C1']);
  assert.deepEqual(credentialLines('languages', 'French, native, English'), ['French — native', 'English']);
  assert.deepEqual(credentialLines('certifications', 'PSM I, 2023, CKA — CNCF — 2021'), ['PSM I — 2023', 'CKA — CNCF — 2021']);
  assert.deepEqual(credentialLines('degrees', 'MSc — Sorbonne — 2015, BSc — Lyon 1 — 2013'), ['MSc — Sorbonne — 2015', 'BSc — Lyon 1 — 2013']);
  // A degree with a comma in its name stays whole.
  assert.deepEqual(credentialLines('degrees', 'Master MIAGE, apprenticeship — Dauphine — 2018'), ['Master MIAGE, apprenticeship — Dauphine — 2018']);
  assert.deepEqual(credentialLines('certifications', 'CKA — CNCF — 2021\nPSM I — 2023'), ['CKA — CNCF — 2021', 'PSM I — 2023']);
});

test('what the CV parser extracts comes back field for field, hyphens and all', async () => {
  const m = await import('../apps/admin/src/candidate-intake.ts');
  const degree = m.educationLines([{ degree: 'Master MIAGE', school: 'Université Paris - Dauphine', start_year: '2016', end_year: '2018' }]);
  assert.deepEqual(m.educationEntry(degree), { degree: 'Master MIAGE', school: 'Université Paris - Dauphine', year: '2016–2018' });
  const certification = m.certificationLines([{ name: 'AWS Solutions Architect - Associate', issuer: 'Amazon Web Services', year: '2022' }]);
  assert.deepEqual(m.certificationEntry(certification), { name: 'AWS Solutions Architect - Associate', issuer: 'Amazon Web Services', year: '2022' });
  const language = m.languageLines([{ language: 'English', level: 'C1 - professional' }]);
  assert.deepEqual(m.languageEntry(language), { language: 'English', level: 'C1 - professional' });
  // Single known year: end_year alone, or start_year alone.
  assert.equal(m.educationEntry(m.educationLines([{ degree: 'Bac S', school: '', start_year: '', end_year: '2012' }])).year, '2012');
});
